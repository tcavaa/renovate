'use client';

import { effectiveSplit } from '@/lib/design/plan/studio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Eraser, LayoutGrid, PaintBucket, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { DesignSteps } from '@/components/design/DesignSteps';
import { SwapPanel } from '@/components/design/SwapPanel';
import { FinishPanel } from '@/components/design/FinishPanel';
import { HoverCard, type HoverCardHandle } from '@/components/design/HoverCard';
import { FloatingPanel } from '@/components/design/FloatingPanel';
import { PhotoDialog, type StudioShot } from '@/components/design/PhotoDialog';
import { ZoomControls, type StudioView } from '@/components/design/StudioControls';
import { PlanWorkspace } from '@/components/plan/PlanWorkspace';
import { ElementInspector } from '@/components/plan/ElementInspector';
import { CategoryRail, Tray, type StudioCategory } from '@/components/studio/BuildBar';
import { FurnitureTray, FURNITURE_DRAG_TYPE } from '@/components/studio/FurnitureTray';
import { CatalogBrowser } from '@/components/studio/CatalogBrowser';
import { FinishCatalog } from '@/components/studio/FinishCatalog';
import { OwnModelDialog } from '@/components/studio/OwnModelDialog';
import { initialCatalogBrowserState, type CatalogBrowserState } from '@/lib/design/products/catalogBrowser';
import { finishOptions, initialFinishBrowserState, type FinishBrowserState } from '@/lib/design/finishes/finishBrowser';
import { BuildTray, BudgetTray, ElectricTray, ELECTRICAL_DRAG_TYPE, FinishesTray, firstFinishScope, isPaintScope, paintScopeOf, TechnicalTray, type FinishScope, type FinishSurface } from '@/components/studio/Trays';
import { StudioTopBar } from '@/components/studio/StudioTopBar';
import { toolHint } from '@/components/plan/PlanToolbar';
import { TutorialOverlay, tutorialSeen } from '@/components/studio/TutorialOverlay';
import { NavHelp } from '@/components/studio/NavHelp';
import { VersionsPanel } from '@/components/studio/VersionsPanel';
import { FixturePanel } from '@/components/studio/FixturePanel';
import { FurnitureDrawer } from '@/components/studio/FurnitureDrawer';
import { PicksPanel, type PickRow } from '@/components/studio/PicksPanel';
import { pickStatuses } from '@/lib/design/layout/pickFit';
import { OpeningPanel } from '@/components/studio/OpeningPanel';
import { DecorPanel } from '@/components/studio/DecorPanel';
import { useShallow } from 'zustand/react/shallow';
import { useDesignActions, useDesignStore } from '@/store/designStore';
import { useDesignCatalog, refreshDesignCatalog } from '@/hooks/useDesignCatalog';
import { useRateBook } from '@/hooks/useRateBook';
import { useLocale, useT } from '@/lib/i18n/client';
import { formatM2L, localizedName } from '@/lib/i18n/labels';
import { priceScene } from '@/lib/design/budget/pricing';
import { buildsPartitions } from '@/lib/design/plan/partitions';
import { effectivePhases } from '@/lib/design/technical/technical';
import { archetypeLabel } from '@/lib/design/products/catalog';
import { RuleWarnings } from '@/components/studio/RuleWarnings';
import { underCeiling } from '@/lib/design/rules/rules';
import { resizeDecor, type DecorExtent, type DecorPlace } from '@/lib/design/decor/resize';
import { adoptHoused } from '@/lib/design/decor/housing';
import { placementOver } from '@/lib/design/decor/overBuilt';
import { lacksHousing } from '@/lib/design/layout/fitted';
import { kitchenLegLength, kitchenLegOf } from '@/lib/design/layout/kitchenCorner';
import { equipmentSignature } from '@/lib/design/technical/equipment';
import { isCustomKitchenItem, kitchenMaterialSignature } from '@/lib/design/layout/kitchen';
import { loadDesignVersions, saveDesign } from '@/store/saveDesign';
import { DAYLIGHT_HOURS, type DaylightPreset } from '@/lib/design3d/daylight';
import { designStepHref, nextStepHref, technicalCheckHref, technicalComesFirst } from '@/lib/design/steps';
import { TechnicalChecksDialog, useTechnicalChecks } from '@/components/design/TechnicalChecks';
import { HandedOverStudio } from '@/components/studio/HandedOverStudio';
import type { TechnicalCheck } from '@/lib/design/technical/technical';
import { useProjectId } from '@/components/projects/ProjectGate';
import { formatGEL, cn } from '@/lib/utils';
import { ROTATE_STEP_RAD, isPlacementValid, isWallHung, rotateItem as rotatePlacement } from '@/lib/design/layout/manipulate';
import { tightSpotsByItem, type TightSpot } from '@/lib/design/layout/clearance';
import { isBaseFinish, wallEdgeAreaM2 } from '@/lib/design/finishes/zones';
import { isStyleFinish } from '@/lib/design/finishes/surfaces';
import { hasTrims, isTrimSurface, trimFor, trimLengthM } from '@/lib/design/finishes/trims';
import { DEFAULT_WALL_MODE, type WallMode } from '@/lib/design3d/wallMode';
import type { PaintTarget } from '@/lib/design/finishes/paint';

import { fill } from '@/lib/admin/list';
import type { EditorTool, PlanEditorApi } from '@/components/plan/PlanEditor';
import type { DecorPiece, ElectricalKind, OpeningKind, PlacedItem, PlanRoom, TechnicalKind, Vec2 } from '@/lib/design/types';
import { frontDoor, openingProductKind } from '@/lib/design/plan/openings';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { ViewerApi, EditMode } from '@/components/design/Viewer3D';
import { SceneLoading } from '@/components/design/SceneLoading';
import { usePlanGate } from '@/hooks/usePlan';

/**
 * Three.js touches `window` at import time, so the viewport is client-only. Everything else
 * — the bars, the trays, the panels — renders server-side as normal.
 */
const Viewer3D = dynamic(() => import('@/components/design/Viewer3D').then((m) => m.Viewer3D), {
  ssr: false,
  loading: () => <ViewerFallback />,
});

type SurfaceSelection = { roomId: string; surface: 'floor' | 'wall'; wallIndex?: number } | null;

const CATEGORY_MODE: Record<StudioCategory, EditMode> = { build: 'build', furniture: 'furniture', electric: 'electrical', technical: 'build', finishes: 'finishes', budget: 'furniture' };
/**
 * How far the pointer may travel between going down and coming up and still count as a
 * click. Past it the gesture was a drag — of the camera, or of a fitting already on the
 * wall — and a drag must not leave a new fitting where it started.
 */
const CLICK_SLOP_PX = 5;

/** The board's tools in each category (the select tool also slides the view: a drag from the empty sheet pans). */
const CATEGORY_TOOLS: Record<StudioCategory, EditorTool[]> = {
  build: ['select', 'wall', 'room', 'divider', 'door', 'window', 'archway', 'railing', 'column', 'beam'],
  furniture: ['select'],
  electric: ['select', 'electrical'],
  technical: ['select', 'technical'],
  finishes: ['select', 'paint'],
  budget: ['select'],
};

/**
 * The studio — steps 5 and 6 of the journey, one canvas. A full-bleed 3D (or 2D, or
 * walk-through) view with everything else floating over it, the way a game's build mode
 * works: a rail of categories down the left (build · furniture · electric & light ·
 * finishes · budget) above the rooms, a tray along the bottom with the open category's tools
 * or its shelf of products; the selected thing's card sits on the right; the top bar holds
 * the view, undo/redo, the structure lock, the kept versions and the way on. A product or a
 * fitting dragged from a tray rides on the pointer in the 3D view from the moment the drag
 * starts. Whatever opens on the right (the item card, the inspector, the versions) is an
 * overlay on the canvas: nothing else moves for it. Finishes are picked from the tray of
 * the finishes category, and only there does a click on a floor or a wall choose the
 * surface. Walls, doors and windows start locked; unlocking them lets the person drag walls
 * in 3D (or draw new ones in 2D). Every change is undoable and the existing house is kept
 * as version 01.
 *
 * The plan decides what may change (docs/subscriptions.md): without the catalogue nothing is
 * added, swapped, removed or finished anew, without moving furniture nothing is moved or turned
 * (the 3D view holds every piece where it stands — `lockItems` — and the board drags none), and
 * the walk-through, the photo for a render and a piece of one's own are Professional's. Each such
 * handler goes through `gate`, which opens the upgrade dialogue; the buttons wear the plan's lock.
 */
export default function StudioPage() {
  const t = useT();
  const locale = useLocale();
  const searchParams = useSearchParams();
  const projectId = useProjectId();
  const { can, gate, needs } = usePlanGate();
  const canCatalog = can('catalog');
  const canMove = can('moveFurniture');
  // The actions keep their identity, the fields are picked one by one: the page (and every
  // callback it hands the 3D view) re-renders for what it shows, not for every store change.
  const store = useDesignActions();
  const {
    plan,
    styleId,
    mode,
    homeState,
    budgetGel,
    items,
    finishes,
    electrical,
    decor,
    styleProfile,
    focusRoomId,
    selectedItemId,
    selectedElement,
    carryingItemId,
    carryRestore,
    structureLocked,
    canUndo,
    canRedo,
    saveState,
    pendingPicks,
    calculatorPicks,
    generation,
    selectedRoomPart,
    versionCount,
    planSerial,
    handedOver,
  } = useDesignStore(
    useShallow((s) => ({
      plan: s.plan,
      styleId: s.styleId,
      mode: s.mode,
      homeState: s.homeState,
      budgetGel: s.budgetGel,
      items: s.items,
      finishes: s.finishes,
      electrical: s.electrical,
      decor: s.decor,
      styleProfile: s.styleProfile,
      focusRoomId: s.focusRoomId,
      selectedItemId: s.selectedItemId,
      selectedElement: s.selectedElement,
      carryingItemId: s.carryingItemId,
      carryRestore: s.carryRestore,
      structureLocked: s.structureLocked,
      handedOver: s.handedOver,
      canUndo: s.history.past.length > 0,
      canRedo: s.history.future.length > 0,
      saveState: s.saveState,
      pendingPicks: s.pendingPicks,
      calculatorPicks: s.calculatorPicks,
      generation: s.generation,
      selectedRoomPart: s.selectedRoomPart,
      versionCount: s.versions.length,
      planSerial: s.planSerial,
    }))
  );
  const { products, shelf } = useDesignCatalog();
  const { book } = useRateBook();
  // A renovation that builds the partition walls (a black frame) shows which of them already stand.
  const wallBuilding = mode === 'full' && !!homeState && !!plan && buildsPartitions(effectivePhases(homeState, plan.technical?.works ?? null));

  // Calculator picks that arrived for an existing design go into it once the catalogue is here.
  useEffect(() => {
    if (pendingPicks && products.length > 0) store.applyPendingPicks(products);
  }, [pendingPicks, products, store]);

  // The calculation's furniture picks and where each stands — in its room, moved to another of its
  // type, or not in the 3D (Nini's decision 13): the furniture panel lists them, and a pick left out
  // is said once over the canvas until the person looks.
  const pickRows = useMemo<PickRow[]>(() => {
    if (!calculatorPicks || pendingPicks) return [];
    const rows: PickRow[] = pickStatuses(calculatorPicks.furniture, items, generation);
    // A pick for the whole flat (a WC from the materials catalogue) that no slot could take.
    (generation?.unplacedPicks ?? []).forEach((entry, i) => {
      if (entry.roomId === null && !items.some((item) => item.product?.productId === entry.productId)) rows.push({ index: rows.length + i, roomId: null, productId: entry.productId, state: 'unplaced', itemId: null, placedIn: null, reason: 'no_fit' });
    });
    return rows;
  }, [calculatorPicks, pendingPicks, items, generation]);
  const unplacedPicks = pickRows.filter((row) => row.state === 'unplaced' && row.reason === 'no_fit').length;
  const movedPicks = pickRows.filter((row) => row.state === 'moved').length;
  const [picksNoticeSeen, setPicksNoticeSeen] = useState(false);

  // Every door and window is a product where the catalogue has one — also in a design
  // saved before doors and windows were products, and one dropped on the 2D board, which
  // knows nothing of the catalogue.
  const openingsWithoutProduct = plan?.rooms.reduce((n, r) => n + r.openings.filter((o) => !!openingProductKind(o) && !o.product).length, 0) ?? 0;
  useEffect(() => {
    if (products.length > 0 && openingsWithoutProduct > 0) store.ensureOpeningProducts(products);
  }, [products, openingsWithoutProduct, store]);

  // Every radiator is a product too, its sections counted from its room — also in a design
  // saved before radiators were products, and after a room was resized under one.
  const radiatorSignature = plan ? (plan.technical?.points ?? []).filter((p) => p.kind === 'radiator').map((p) => `${p.id}:${p.product?.productId ?? ''}:${p.product?.qty ?? ''}:${p.sections ?? ''}`).join('|') + `#${plan.rooms.map((r) => r.areaM2).join(',')}` : '';
  useEffect(() => {
    if (products.length > 0 && radiatorSignature.includes(':')) store.ensureRadiatorProducts(products);
  }, [products, radiatorSignature, store]);

  // And every socket, switch and light: a fitting placed before its kind was sold — a TV or a
  // data socket — is bought as the catalogue's best of its kind once there is one.
  const fittingsWithoutProduct = electrical.filter((p) => !p.product).length;
  useEffect(() => {
    if (products.length > 0 && fittingsWithoutProduct > 0) store.ensureFixtureProducts(products);
  }, [products, fittingsWithoutProduct, store]);

  // So is the equipment — the panel, the boiler, the air conditioners, a hood in the kitchen
  // and a fan in the bathroom, the drains — each the right kind for the room it is in.
  const equipmentKey = equipmentSignature(plan);
  useEffect(() => {
    if (products.length > 0 && equipmentKey) store.ensureEquipmentProducts(products);
  }, [products, equipmentKey, store]);

  // A made-to-measure kitchen is made in one of the kitchen maker's materials, bought by the façade it has.
  const kitchenKey = kitchenMaterialSignature(items);
  useEffect(() => {
    if (products.length > 0 && kitchenKey) store.ensureKitchenMaterials(products);
  }, [products, kitchenKey, store]);

  // The kept versions arrive on their own (they are left out of the page and the browser's copy).
  const versionsLoaded = useDesignStore((s) => s.versionsLoaded);
  useEffect(() => {
    if (!versionsLoaded) void loadDesignVersions(projectId).catch(() => undefined);
  }, [versionsLoaded, projectId]);

  // The existing house is kept the first time the studio opens on a plan — once the versions
  // are here, so a baseline already kept is found rather than taken again.
  useEffect(() => {
    if (versionsLoaded && plan && plan.rooms.length > 0) store.ensureExistingVersion(t.build.versionStart);
    // Once per plan identity is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.rooms.length, versionsLoaded]);

  const [view, setViewState] = useState<StudioView>('3d');
  /** The walk-through is Professional's: the switch and the 3 key open the upgrade instead. */
  const setView = useCallback((next: StudioView) => {
    if (next === 'walk' && !gate('walk')) return;
    setViewState(next);
  }, [gate]);
  const [category, setCategory] = useState<StudioCategory>(() => (searchParams.get('tool') === 'finishes' ? 'finishes' : 'furniture'));
  const [trayOpen, setTrayOpen] = useState(true);
  const [buildTool, setBuildTool] = useState<EditorTool>('select');
  const [thicknessM, setThicknessM] = useState(plan?.wallThicknessM ?? 0.12);
  const [electricalKind, setElectricalKind] = useState<ElectricalKind>('socket');
  const [electricalArmed, setElectricalArmed] = useState(false);
  const [technicalKind, setTechnicalKind] = useState<TechnicalKind>('water_supply');
  const [technicalArmed, setTechnicalArmed] = useState(false);
  // The first chip of each surface is the smallest piece — a square metre — and that is what the brush opens on.
  const [finishScopeState, setFinishScope] = useState<FinishScope>('cell');
  const [finishSurface, setFinishSurface] = useState<FinishSurface>('floor');
  // A square metre of wall needs the height of the click, which the board has not: while
  // the board is the view the brush is the metre-wide strip (the chip stands disabled and
  // says why), and the square metre is back the moment the 3D view is.
  const finishScope: FinishScope = view === '2d' && finishScopeState === 'patch' ? 'strip' : finishScopeState;
  /**
   * The brush of the two painting scopes: the product a click on a floor tile or a wall
   * strip lays down. `null` is the style's default — the eraser — and `undefined` an empty
   * brush, which paints nothing until a swatch is picked.
   */
  const [brush, setBrush] = useState<CatalogProduct | null | undefined>(undefined);
  const [wallMode, setWallMode] = useState<WallMode>(DEFAULT_WALL_MODE);
  const [daylight, setDaylight] = useState<DaylightPreset>('noon');
  const [rotateBlocked, setRotateBlocked] = useState(false);
  const [selectedSurface, setSelectedSurface] = useState<SurfaceSelection>(null);
  // A floor or wall picked out belongs to the room in focus when it was picked. Another room
  // in focus — or the whole flat — lets go of it: kept, "every room" went on laying the pick
  // in the room clicked before, and only there. Followed while rendering, as React asks; a
  // click that brings its own room into focus keeps the surface it picked.
  const [surfaceFocus, setSurfaceFocus] = useState(focusRoomId);
  if (surfaceFocus !== focusRoomId) {
    setSurfaceFocus(focusRoomId);
    if (selectedSurface && selectedSurface.roomId !== focusRoomId) setSelectedSurface(null);
  }
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  // The controls card starts folded: it is a reminder, not a panel, and open by default it
  // sat across the furniture list in the same corner.
  const [navOpen, setNavOpen] = useState(false);
  const [shot, setShot] = useState<StudioShot | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  /** The one refusal banner: what was refused, or null while nothing was. */
  const [refused, setRefused] = useState<string | null>(null);
  /** "Empty the rooms" asks first — in a dialogue of ours, not the browser's. */
  const [clearOpen, setClearOpen] = useState(false);
  // The catalogue modal: shut, open, or folded to a chip while a piece from it is placed.
  // Its search and filters live here so that coming back finds them as they were left.
  const [catalogBrowser, setCatalogBrowser] = useState<'closed' | 'open' | 'minimized'>('closed');
  const [catalogState, setCatalogState] = useState<CatalogBrowserState>(initialCatalogBrowserState);
  const [catalogLast, setCatalogLast] = useState<CatalogProduct | null>(null);
  // The finishes catalogue, the same way: folded to a chip while its pick is laid or painted.
  const [finishCatalog, setFinishCatalog] = useState<'closed' | 'open' | 'minimized'>('closed');
  const [finishCatalogState, setFinishCatalogState] = useState<FinishBrowserState>(initialFinishBrowserState);
  const [finishCatalogLast, setFinishCatalogLast] = useState<CatalogProduct | null>(null);
  /** The dialog for a piece of the person's own. */
  const [ownDialogOpen, setOwnDialogOpen] = useState(false);
  const hoverCard = useRef<HoverCardHandle>(null);
  const [viewerApi, setViewerApi] = useState<ViewerApi | null>(null);
  /** The 2D board's controls while it is the view: the carried piece follows a drag through it. */
  const [planApi, setPlanApi] = useState<PlanEditorApi | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [workspaceEl, setWorkspaceEl] = useState<HTMLDivElement | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const router = useRouter();
  /**
   * A renovation's technical checks, in the studio (`TechnicalChecksDialog`): opened by the
   * "budget" button while a check is still waiting (going on goes to the budget), or from the
   * Technical section's works button (finishing comes back to the studio).
   */
  const [checksOpen, setChecksOpen] = useState<{ at: TechnicalCheck; goingOn: boolean } | null>(null);
  const { unchecked: technicalUnchecked } = useTechnicalChecks();
  /** What is being dragged from a tray right now, so the view can show it under the pointer. */
  const [draggingKind, setDraggingKind] = useState<ElectricalKind | null>(null);
  /** The category, readable from the viewer's long-lived callbacks. */
  const categoryRef = useRef(category);
  useEffect(() => {
    categoryRef.current = category;
  }, [category]);
  /** The dragged product has been put on the pointer in 3D (a carry the drop or the drag's end resolves). */
  const dragCarry = useRef(false);
  /** A product dropped before the viewer carried it: where it landed, applied once it does. */
  const pendingDrop = useRef<{ x: number; y: number } | null>(null);
  /** The canvas layer alone — the floating chrome above it must not place anything. */
  const canvasLayer = useRef<HTMLDivElement | null>(null);
  /** Where the pointer went down, to tell a click from the end of a drag. */
  const pressAt = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    // A studio with no plan is the "upload one first" card; claiming step 5 there would
    // make the journey's resume send people back to it for ever.
    const ready = (useDesignStore.getState().plan?.rooms.length ?? 0) > 0;
    if (searchParams.get('tool') === 'finishes') {
      setCategory('finishes');
      if (ready) store.setStep(6);
    } else if (ready) store.setStep(5);
    // Only the query parameter matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // The tour, once, when the studio is first seen.
  useEffect(() => {
    if (plan && !tutorialSeen()) setTourOpen(true);
    // On mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The studio always opens on the whole flat. A room picked out on the board of another step
  // — the plan, the technical setup — is that board's selection, not the view to open on.
  useEffect(() => {
    store.setFocusRoom(null);
    // On mount only: a room chosen here stays chosen between the furniture and the finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!refused) return;
    const handle = window.setTimeout(() => setRefused(null), 2200);
    return () => window.clearTimeout(handle);
  }, [refused]);

  // The workspace itself goes full screen (not the page), so the header and step strip drop
  // away and the canvas gets every pixel; the floating chrome stays with it.
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === workspaceRef.current && !!workspaceRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void workspaceRef.current?.requestFullscreen?.();
  }, []);
  const setWorkspace = useCallback((el: HTMLDivElement | null) => {
    workspaceRef.current = el;
    setWorkspaceEl(el);
  }, []);

  const scene = useMemo(() => ({ styleId, mode, budgetGel, items, finishes, electrical, decor, styleProfile }), [styleId, mode, budgetGel, items, finishes, electrical, decor, styleProfile]);

  const cost = useMemo(
    () =>
      plan
        ? priceScene(plan, scene, {
            homeState: homeState ?? undefined,
            book,
            locale,
            surfaceLabels: { floor: t.design.finishFloor, wall: t.design.finishWall, ceiling: t.design.finishCeiling },
          })
        : null,
    [plan, scene, homeState, book, t, locale]
  );

  const selected = items.find((i) => i.id === selectedItemId) ?? null;
  const editMode: EditMode = CATEGORY_MODE[category];

  // Stable handlers: the viewer keeps native listeners subscribed for the life of these.
  const onHoverItem = useCallback((item: PlacedItem | null, screen: { x: number; y: number } | null) => {
    if (item && screen) hoverCard.current?.show(item, screen);
    else hoverCard.current?.hide();
  }, []);
  const onSelectItem = useCallback(
    (id: string | null) => {
      store.selectItem(id);
      if (id) setSelectedSurface(null);
    },
    [store]
  );
  // A tap on a floor or a wall chooses the surface the finishes tray applies to — in the
  // finishes category only. Elsewhere the floor and the walls are just the room.
  const onSelectSurface = useCallback(
    (sel: SurfaceSelection) => {
      if (categoryRef.current !== 'finishes') return;
      setSelectedSurface(sel);
      if (sel) {
        store.selectItem(null);
        store.selectElement(null);
        setFinishSurface(sel.surface);
        setFinishScope(firstFinishScope(sel.surface));
        setTrayOpen(true);
      }
    },
    [store]
  );
  // A click with the brush: the tile or the strip takes what is in it. An empty brush paints
  // nothing; the tray says to pick a material first.
  const brushRef = useRef(brush);
  useEffect(() => {
    brushRef.current = brush;
  }, [brush]);
  const onPaint = useCallback(
    (target: PaintTarget) => {
      if (categoryRef.current !== 'finishes') return;
      setTrayOpen(true);
      if (brushRef.current === undefined) return;
      if (!gate('catalog')) return;
      store.paintSurface(target, brushRef.current);
    },
    [store, gate]
  );
  const onPlaceItem = useCallback((itemId: string, position: Vec2, rotation: number, roomId: string, elevationM?: number) => store.placeItem(itemId, position, rotation, roomId, elevationM), [store]);
  const onApi = useCallback((api: ViewerApi | null) => setViewerApi(api), []);
  const lockedMoveNote = t.plans.studioLockedFurniture;
  const onLockedDrag = useCallback(() => setRefused(lockedMoveNote), [lockedMoveNote]);
  const onCarryPlaced = useCallback(
    (itemId: string) => {
      // With the catalogue, what is built for the piece set down is made in the joiner's material.
      store.finishCarry(products);
      store.selectItem(itemId);
    },
    [store, products]
  );
  const onSelectElement = useCallback((sel: Parameters<typeof store.selectElement>[0]) => store.selectElement(sel), [store]);
  const onOffsetWall = useCallback((wallId: string, distance: number) => store.offsetWall(wallId, distance), [store]);
  const onMoveColumn = useCallback((id: string, position: Vec2) => store.updateColumn(id, { position }), [store]);
  const onMoveElectrical = useCallback((id: string, position: Vec2) => store.moveElectricalPoint(id, position), [store]);
  const onMoveOpening = useCallback((roomId: string, openingId: string, tt: number) => store.moveOpening(roomId, openingId, tt), [store]);
  // A decor piece resized — by its arrows in 3D or its card's sizes — measured on its room as the
  // card shows it (under a lowered ceiling) and kept on its wall (`lib/design/decor/resize`).
  const onResizeDecor = useCallback(
    (id: string, resize: (piece: DecorPiece, room: PlanRoom) => DecorExtent | null) => {
      if (!plan || !gate('catalog')) return;
      const piece = decor.find((d) => d.id === id);
      const room = piece ? plan.rooms.find((r) => r.id === piece.roomId) : undefined;
      const extent = piece && room ? resize(piece, underCeiling(room, plan)) : null;
      if (extent) store.setDecorExtent(id, extent);
    },
    [plan, decor, gate, store]
  );
  const onDecorDragged = useCallback((id: string, extent: DecorExtent) => onResizeDecor(id, () => extent), [onResizeDecor]);
  // A decor piece dragged by its body: along its wall, up it, or onto another wall of its room.
  const onMoveDecor = useCallback(
    (id: string, place: DecorPlace) => {
      if (plan && gate('catalog')) store.moveDecor(id, place);
    },
    [plan, gate, store]
  );
  // The joinery and boxes with the furniture they were built for named (`adoptHoused`), for the cards.
  const housedDecor = useMemo(() => (plan ? adoptHoused(decor, items, plan.rooms) : decor), [decor, items, plan]);

  // The 3D view and the 2D board both carry; the walk-through has no pointer to carry on, so
  // entering it with a piece still on the pointer gives the piece up the way Escape does — an
  // added one goes, a swap that found no room is the old sofa again.
  useEffect(() => {
    if (view === 'walk' && carryingItemId) store.cancelCarry();
  }, [view, carryingItemId, store]);

  // A product dropped before the view carried it is set down where it was dropped as soon
  // as the carry exists.
  useEffect(() => {
    const drop = pendingDrop.current;
    const target = view === '3d' ? viewerApi : view === '2d' ? planApi : null;
    if (!carryingItemId || !drop || !target) return;
    pendingDrop.current = null;
    target.dropCarriedAt(drop.x, drop.y);
  }, [carryingItemId, viewerApi, planApi, view]);


  const rotateSelected = useCallback(
    (steps: number) => {
      if (!selected || !plan || selected.locked) return;
      if (!gate('moveFurniture')) return;
      if (carryingItemId && selected.id === carryingItemId) {
        // A hung piece on the pointer faces out of whichever wall it is over; a turn means nothing.
        if (isWallHung(selected)) return;
        const pose = view === '2d' ? planApi?.carryPose() : viewerApi?.carryPose();
        store.placeItem(selected.id, pose?.position ?? selected.position, selected.rotation + steps * ROTATE_STEP_RAD, pose?.roomId ?? selected.roomId, pose?.elevationM);
        setRotateBlocked(false);
        return;
      }
      const room = plan.rooms.find((r) => r.id === selected.roomId);
      if (!room) return;
      const result = rotatePlacement(room, selected, steps, items, plan.rooms);
      setRotateBlocked(!result.valid);
      // A hung piece goes round to the next wall at the height it hung at (`turnOnWall`).
      store.placeItem(selected.id, result.position, result.rotation, room.id, result.elevationM);
    },
    [selected, plan, items, store, carryingItemId, viewerApi, planApi, view, gate]
  );

  useEffect(() => setRotateBlocked(false), [selectedItemId]);

  /**
   * An exact angle from the card's slider or number: the piece turns in place to it, any
   * angle at all, and the outline says whether it still fits there (a refused turn would
   * make a sofa impossible to turn in any room without spare floor — see `rotateItem`).
   */
  const rotateSelectedTo = useCallback(
    (radians: number) => {
      if (!selected || !plan || selected.locked) return;
      if (!gate('moveFurniture')) return;
      const room = plan.rooms.find((r) => r.id === selected.roomId);
      if (!room) return;
      store.placeItem(selected.id, selected.position, radians, room.id);
      setRotateBlocked(!isPlacementValid(room, { ...selected, rotation: radians }, items, plan.rooms));
    },
    [selected, plan, items, store, gate]
  );

  /**
   * Escape puts down whatever is in hand that is not a piece on the pointer: a drawing tool,
   * an armed fitting or technical point, the brush. On the board the board says when — a
   * wall run in progress is ended first (`PlanWorkspace.onEscape`); in 3D there is nothing
   * to end first.
   */
  const putToolsDown = useCallback(() => {
    setBuildTool('select');
    setElectricalArmed(false);
    setTechnicalArmed(false);
    // The brush is emptied, but where a pick goes stays as it was: Escape in another category
    // (building, say) used to switch the finishes tray to "the whole room" behind the person's back.
    setBrush(undefined);
  }, []);

  // The fitting riding on the pointer is put away when the tool is, and when the 3D view is left.
  useEffect(() => {
    if (!electricalArmed || view !== '3d') viewerApi?.clearElectricalPreview();
  }, [electricalArmed, view, viewerApi]);

  // Keys: R turns, M mirrors, Ctrl+Z/Y undo and redo, Ctrl+C/V copy and paste, Ctrl+D
  // duplicates, Delete removes, Escape clears, 1/2/3 switch the view. The 2D board handles
  // Delete and Escape itself.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable)) return;
      // A catalogue modal has the keyboard while it is open: Delete there must not take the
      // selected piece out of the room behind it, and Escape is its own to close with.
      if (catalogBrowser === 'open' || finishCatalog === 'open') return;
      const code = event.code;
      if (event.metaKey || event.ctrlKey) {
        if (code === 'KeyZ' && !event.shiftKey) {
          event.preventDefault();
          store.undo();
        } else if (code === 'KeyY' || (code === 'KeyZ' && event.shiftKey)) {
          event.preventDefault();
          store.redo();
        } else if (code === 'KeyC' && selectedItemId) {
          event.preventDefault();
          store.copyItem(selectedItemId);
        } else if (code === 'KeyV') {
          event.preventDefault();
          if (gate('catalog')) store.pasteItem(focusRoomId);
        } else if (code === 'KeyD' && selectedItemId) {
          event.preventDefault();
          if (gate('catalog')) store.duplicateItem(selectedItemId, { carry: view !== 'walk' });
        }
        return;
      }
      if (code === 'Escape') {
        if (carryingItemId) store.cancelCarry();
        else {
          store.selectItem(null);
          store.selectElement(null);
        }
        setSelectedSurface(null);
        // A fitting or a technical point armed for the next click is disarmed whatever the
        // view; the rest of the tools are the board's to put down while it is showing.
        setElectricalArmed(false);
        setTechnicalArmed(false);
        if (view !== '2d') putToolsDown();
      } else if (code === 'KeyR' && selectedItemId) {
        event.preventDefault();
        rotateSelected(event.shiftKey ? -1 : 1);
      } else if (code === 'KeyM' && selectedItemId) {
        event.preventDefault();
        if (gate('moveFurniture')) store.mirrorItem(selectedItemId);
      } else if ((code === 'Delete' || code === 'Backspace') && view !== '2d') {
        if (selectedItemId) {
          const item = items.find((i) => i.id === selectedItemId);
          if (item && !item.locked && gate('catalog')) store.removeItem(selectedItemId);
        } else if (selectedElement) {
          const structural = selectedElement.kind === 'wall' || selectedElement.kind === 'opening' || selectedElement.kind === 'column' || selectedElement.kind === 'beam';
          if (structural && structureLocked) return;
          if (selectedElement.kind === 'wall') {
            if (selectedElement.ids && selectedElement.ids.length > 1) store.removeWalls(selectedElement.ids);
            else store.removeWall(selectedElement.id);
          }
          if (selectedElement.kind === 'opening') store.removeOpening(selectedElement.roomId, selectedElement.id);
          if (selectedElement.kind === 'column') store.removeColumn(selectedElement.id);
          if (selectedElement.kind === 'beam') store.removeBeam(selectedElement.id);
          if (selectedElement.kind === 'electrical') store.removeElectricalPoint(selectedElement.id);
          if (selectedElement.kind === 'zone' && gate('catalog')) store.removeFinishZone(selectedElement.roomId, selectedElement.id);
        }
      } else if (code === 'Digit1') setView('2d');
      else if (code === 'Digit2') setView('3d');
      else if (code === 'Digit3') setView('walk');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rotateSelected, selectedItemId, selectedElement, carryingItemId, store, focusRoomId, items, structureLocked, view, setView, putToolsDown, catalogBrowser, finishCatalog, gate]);

  /** How many technical points of each kind stand on the plan, for the tray's tiles. */
  const technicalCounts = useMemo(() => {
    const counts: Partial<Record<TechnicalKind, number>> = {};
    for (const point of plan?.technical?.points ?? []) counts[point.kind] = (counts[point.kind] ?? 0) + 1;
    return counts;
  }, [plan]);
  const electricalCounts = useMemo(() => {
    const counts: Partial<Record<ElectricalKind, number>> = {};
    for (const point of electrical) counts[point.kind] = (counts[point.kind] ?? 0) + 1;
    return counts;
  }, [electrical]);

  const itemsPerRoom = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) counts.set(item.roomId, (counts.get(item.roomId) ?? 0) + 1);
    return counts;
  }, [items]);

  /** Saves the design as it stands (a draft is enough) and returns the project id. */
  const ensureSaved = useCallback(async () => (await saveDesign({ draft: true })).id, []);

  /** The tour opens what each card points at: the help card, the furniture shelf, the finishes. */
  const onTourStep = useCallback((index: number) => {
    if (index === 1) setNavOpen(true);
    if (index === 4) {
      setCategory('furniture');
      setTrayOpen(true);
    }
    if (index === 6) {
      setCategory('finishes');
      setTrayOpen(true);
    }
  }, []);

  if (!plan || plan.rooms.length === 0) {
    return (
      <>
        <DesignSteps current={5} />
        <div className="container py-20 text-center">
          <h1 className="font-display text-2xl">{t.design.needPlanTitle}</h1>
          <p className="mt-2 text-ink-muted">{t.design.needPlanDesc}</p>
          <Button asChild className="mt-6">
            <Link href={designStepHref(projectId, 1)}>{t.design.addPlan}</Link>
          </Button>
        </div>
      </>
    );
  }

  // Gone on to the brigade: the flat to look at, with the way back to the budget to change it.
  if (handedOver) return <HandedOverStudio plan={plan} scene={scene} finishes={finishes} electrical={electrical} />;

  // A renovation lays its technical points here, in the Technical section — and the budget
  // waits until its checks have been gone through: the "budget" button opens them on the first
  // still waiting, and going on from the last goes to the budget.
  const technicalHere = !technicalComesFirst(homeState, mode);
  const budgetHref = nextStepHref(projectId, 5, homeState, mode);
  const goToBudget = (event: React.MouseEvent) => {
    if (!technicalHere || technicalUnchecked.length === 0) return;
    event.preventDefault();
    setCategory('technical');
    setTrayOpen(true);
    setChecksOpen({ at: technicalUnchecked[0], goingOn: true });
  };
  // One press places the technical points and the radiators, and counts for the check.
  const generateTechnical = () => {
    store.placeTechnical(products);
    store.markTechnicalChecked(['auto']);
  };

  const focusRoom = plan.rooms.find((r) => r.id === focusRoomId) ?? null;
  // The shelf opens on a studio as the half picked out on the board, the living half otherwise.
  const focusShelfType = focusRoom?.type === 'studio' ? (effectiveSplit(focusRoom).parts[selectedRoomPart?.roomId === focusRoom.id ? selectedRoomPart.part : 1]) : (focusRoom?.type ?? null);
  const visibleItems = focusRoom ? items.filter((i) => i.roomId === focusRoom.id) : items;
  const tightSpots: Map<string, TightSpot> = tightSpotsByItem(plan.rooms, items);
  const roomNameOf = (id: string) => plan.rooms.find((r) => r.id === id)?.name ?? '';
  const lightsOn = electrical.filter((p) => p.kind.startsWith('light_') && p.on !== false).length;
  const currentStep = category === 'finishes' ? 6 : 5;

  /** The rail: the same category again folds its tray. */
  const pickCategory = (next: StudioCategory) => {
    if (next === category) setTrayOpen((v) => !v);
    else {
      setCategory(next);
      setTrayOpen(true);
      // The finishes open on the surface's first chip, the square metre, whatever was left before.
      if (next === 'finishes') setFinishScope(firstFinishScope(finishSurface));
    }
    setElectricalArmed(false);
    setTechnicalArmed(false);
    if (next !== 'build') setBuildTool('select');
    if (next === 'build' || next === 'electric' || next === 'technical') store.selectItem(null);
    // The finishes catalogue's chip is a way back to the brush's shelf; elsewhere it means nothing.
    if (next !== 'finishes') setFinishCatalog((s) => (s === 'minimized' ? 'closed' : s));
    // The technical points are placed on the board, where the plan is: the 3D view has no
    // way to show a pipe run or a panel, so the studio switches for them.
    if (next === 'technical' && view !== '2d') setView('2d');
  };

  /** A build tool that draws needs the 2D board; the studio switches for it. */
  const pickBuildTool = (tool: EditorTool) => {
    setBuildTool(tool);
    if (tool !== 'select' && view !== '2d') setView('2d');
  };

  const endDragCarry = () => {
    if (dragCarry.current) {
      dragCarry.current = false;
      store.cancelCarry();
    }
  };

  /**
   * A tile clicked on the shelf: the product goes on the pointer (`beginAdd`), in the 3D
   * view and on the 2D board alike, and a click sets it down where it fits. It used to be
   * stood in the room by itself on the board, wherever the layout found a spot, which read
   * as the shelf placing furniture on its own.
   */
  const pickProduct = (product: CatalogProduct): boolean => view !== 'walk' && gate('catalog') && store.beginAdd(product, focusRoomId) !== null;

  /**
   * "Place" in the catalogue modal: the product goes on the pointer like a tile off the
   * shelf, and the modal folds to a chip so the room is in view to set it down in. The chip
   * opens it again with the search and the filters as they were.
   */
  const placeFromCatalog = (product: CatalogProduct): boolean => {
    if (!pickProduct(product)) return false;
    setCatalogLast(product);
    setCatalogBrowser('minimized');
    return true;
  };

  /**
   * A tile picked up on the shelf: the product is put on the pointer at once (`beginAdd`) —
   * the tile's own picture is not dragged — and the model, or its footprint on the board,
   * follows the drag until it is dropped or the drag ends off the canvas.
   */
  const onDragProduct = (product: CatalogProduct | null) => {
    if (!product) {
      endDragCarry();
      return;
    }
    if (view === 'walk' || (view === '3d' && !viewerApi) || (view === '2d' && !planApi)) return;
    if (!gate('catalog')) return;
    if (store.beginAdd(product, focusRoomId) !== null) dragCarry.current = true;
  };

  /**
   * Dragging from a tray over the view: a carried product follows the pointer; a fitting
   * shows a ghost snapped to the nearest wall. Leaving the view takes the ghost away.
   */
  const onDragOver = (event: React.DragEvent) => {
    const types = event.dataTransfer.types;
    if (types.includes(FURNITURE_DRAG_TYPE)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (dragCarry.current) {
        if (view === '3d') viewerApi?.moveCarriedTo(event.clientX, event.clientY);
        else if (view === '2d') planApi?.moveCarriedTo(event.clientX, event.clientY);
      }
      return;
    }
    if (types.includes(ELECTRICAL_DRAG_TYPE)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (view === '3d' && viewerApi && draggingKind) viewerApi.previewElectricalAt(draggingKind, event.clientX, event.clientY);
    }
  };
  const onDragLeave = (event: React.DragEvent) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    viewerApi?.clearElectricalPreview();
  };

  /** A product or a fitting dragged from a tray and let go over the canvas. */
  const onDrop = (event: React.DragEvent) => {
    const kind = event.dataTransfer.getData(ELECTRICAL_DRAG_TYPE) as ElectricalKind | '';
    if (kind) {
      event.preventDefault();
      viewerApi?.clearElectricalPreview();
      const at = view === '3d' ? viewerApi?.fixtureSpotAt(kind, event.clientX, event.clientY) : null;
      if (at) {
        const id = store.addElectricalPoint(kind, at.position, at.roomId, products);
        if (id) store.selectElement({ kind: 'electrical', id });
      } else setRefused(t.build.fittingRefused);
      return;
    }
    const raw = event.dataTransfer.getData(FURNITURE_DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    const product = products.find((p) => p.id === Number(raw));
    if (!product || !canCatalog) return;
    const target = view === '3d' ? viewerApi : view === '2d' ? planApi : null;
    if (!target) return;
    if (dragCarry.current) {
      // Already on the pointer: set it down here. A spot that does not fit leaves it on the
      // pointer, outlined red, for the person to move.
      dragCarry.current = false;
      target.dropCarriedAt(event.clientX, event.clientY);
      return;
    }
    const at = view === '3d' && viewerApi ? viewerApi.floorPointAt(event.clientX, event.clientY) : null;
    pendingDrop.current = { x: event.clientX, y: event.clientY };
    if (store.beginAdd(product, at?.roomId ?? focusRoomId ?? null) === null) pendingDrop.current = null;
  };

  /**
   * An armed electrical kind lands where the 3D view is clicked — and only there.
   *
   * This listens on the whole workspace in the capture phase, and the workspace holds the
   * floating chrome as well as the canvas, so three things that are not "put a socket here"
   * used to look exactly like it:
   *
   *  - a click on a tray tile or the rail, which sits *over* the canvas: the ray went
   *    straight through the tray and found the wall behind it, so choosing a kind appeared
   *    to place one by itself;
   *  - a drag, whether of the camera or of a fitting already on the wall: the click that
   *    ends it arrives here, so repositioning a socket left a second one where the drag began;
   *  - a click on a fitting already there, which stacked another on top of it instead of
   *    selecting it.
   */
  const onWorkspaceClick = (event: React.MouseEvent) => {
    if (!electricalArmed || view !== '3d' || !viewerApi) return;
    // Only the canvas places; the chrome floating above it is not the room.
    if (!canvasLayer.current?.contains(event.target as Node)) return;
    // A drag is not a click, however the browser reports it.
    const from = pressAt.current;
    pressAt.current = null;
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > CLICK_SLOP_PX) return;
    // One already here: select it rather than stacking another on top.
    const hit = viewerApi.electricalAt(event.clientX, event.clientY);
    if (hit) {
      store.selectElement({ kind: 'electrical', id: hit });
      return;
    }
    const at = viewerApi.fixtureSpotAt(electricalKind, event.clientX, event.clientY);
    if (!at) return;
    const id = store.addElectricalPoint(electricalKind, at.position, at.roomId, products);
    // Refused when another fitting already holds that piece of wall; say so rather than
    // letting the click look like it did nothing.
    if (id) store.selectElement({ kind: 'electrical', id });
    else setRefused(t.build.fittingRefused);
  };

  const takePhoto = () => {
    if (!viewerApi || !gate('renders')) return;
    const dataUrl = viewerApi.screenshot();
    if (!dataUrl) return;
    setShot({ dataUrl, roomName: focusRoom?.name ?? null, camera: viewerApi.cameraPose() });
    setPhotoOpen(true);
  };

  /**
   * Finish picks go where the scope says: the room, one wall, half the floor, a drawn zone —
   * or, in the two painting scopes, into the brush, to be laid down a click at a time.
   */
  const pickFinish = (surface: FinishSurface, product: CatalogProduct | null) => {
    if (!gate('catalog')) return;
    if (isPaintScope(finishScope)) {
      setBrush(product);
      return;
    }
    const roomId = selectedSurface?.roomId ?? focusRoomId;
    const room = roomId ? plan.rooms.find((r) => r.id === roomId) : null;
    // "The style's own" is a product too, where the catalogue has it: tiles in a bathroom.
    if (!room) {
      store.setFinish(plan.rooms.map((r) => r.id), surface, product, products);
      return;
    }
    if (surface === 'wall' && finishScope === 'wall' && selectedSurface?.wallIndex != null) {
      store.setWallFinish(room.id, selectedSurface.wallIndex, product);
      return;
    }
    store.setFinish([room.id], surface, product, products);
  };

  /**
   * What is being finished, from the tray's tabs or the catalogue's. The brush goes with the
   * surface (a floor laminate does not paint a wall), and each surface opens on its first
   * chip, the smallest piece; a moulding has only the room.
   */
  const chooseFinishSurface = (surface: FinishSurface) => {
    setFinishSurface(surface);
    setFinishScope(firstFinishScope(surface));
    setBrush(undefined);
  };

  /**
   * A finish picked in the catalogue does what its swatch on the shelf does — the brush in a
   * painting scope, laid on the room or the wall otherwise — and the modal folds to a chip so
   * the room is in view to paint or to look at.
   */
  const pickFromFinishCatalog = (product: CatalogProduct) => {
    if (!gate('catalog')) return;
    pickFinish(finishSurface, product);
    setFinishCatalogLast(product);
    setFinishCatalog('minimized');
    setTrayOpen(true);
  };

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
      else setRefused(t.design.openingRefused);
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

  /**
   * What the tray in hand cannot say for itself: a piece riding on the pointer, the
   * walk-through, a fitting armed for the next click, the structure still locked. Everything
   * else — how a tool works, what a shelf is for — each tray says in its own hint line.
   */
  const transientHint = carryingItemId
    ? carryRestore
      ? t.design.carrySwapHint
      : t.design.carryHint
    : view === 'walk'
      ? t.build.walkNoEdit
      : electricalArmed
        ? t.build.hintElectrical
        : category === 'furniture' && !canCatalog
          ? t.plans.studioLockedFurniture
          : category === 'finishes' && !canCatalog
            ? t.plans.studioLockedFinishes
            : null;

  // The furniture shelf keeps a list of what is already standing beside it: the room's own
  // when one is in focus, the whole flat grouped by room otherwise.
  const itemsPanelOpen = category === 'furniture' && !selected && !selectedElement && !versionsOpen;
  const rightPanelOpen = (selected && view !== '2d' && category !== 'finishes') || selectedElement || versionsOpen || itemsPanelOpen;
  const showRightPanel = !!rightPanelOpen && view !== 'walk';
  const trayShown = trayOpen && view !== 'walk';

  // The finishes shelf: the room it applies to, what that surface has now, and the options.
  const finishRoom = plan.rooms.find((r) => r.id === (selectedSurface?.roomId ?? focusRoomId)) ?? null;
  const trimSurface = isTrimSurface(finishSurface) ? finishSurface : null;
  const finishShelfOptions = finishOptions(products, finishSurface, finishRoom, styleId);
  // The style's own finish — a product too, the one its look is — is the "style default" swatch.
  const baseFinishId = (roomId: string) => {
    const base = trimSurface ? trimFor(finishes, roomId, trimSurface) : finishes.find((f) => f.roomId === roomId && f.surface === finishSurface && isBaseFinish(f));
    return base && !isStyleFinish(base) ? (base.product?.productId ?? null) : null;
  };
  const painting = isPaintScope(finishScope);
  // The tool in hand on the 2D board, from the open category: the build tool, an armed fitting
  // or technical point, the brush — else the pointer. Its hint floats above the tray.
  const boardTool: EditorTool = category === 'build' ? buildTool : category === 'electric' ? (electricalArmed ? 'electrical' : 'select') : category === 'technical' ? (technicalArmed ? 'technical' : 'select') : category === 'finishes' && painting ? 'paint' : 'select';
  const boardHint = view === '2d' ? toolHint(t, boardTool, structureLocked) : null;
  const currentFinishId: number | null | 'mixed' | undefined = (() => {
    // While painting, the shelf shows what is in the brush.
    if (painting) return brush === undefined ? undefined : (brush?.id ?? null);
    if (!finishRoom) {
      const ids = plan.rooms.map((r) => baseFinishId(r.id));
      return ids.every((id) => id === ids[0]) ? (ids[0] ?? null) : 'mixed';
    }
    if (finishSurface === 'wall' && finishScope === 'wall' && selectedSurface?.wallIndex != null) {
      return finishes.find((f) => f.roomId === finishRoom.id && f.surface === 'wall' && f.wallIndex === selectedSurface.wallIndex)?.product?.productId ?? baseFinishId(finishRoom.id);
    }
    return baseFinishId(finishRoom.id);
  })();
  const canClearPartial = !!finishRoom && !trimSurface && finishes.some((f) => f.roomId === finishRoom.id && f.surface === finishSurface && !isBaseFinish(f));
  const hasSelectedWall = selectedSurface?.surface === 'wall' && selectedSurface.wallIndex != null;
  const finishArea = painting
    ? null
    : finishRoom && trimSurface
      ? `${trimLengthM(finishRoom, trimSurface)} ${t.design.finishPerM}`
      : finishRoom
    ? finishSurface === 'wall' && finishScope === 'wall' && selectedSurface?.wallIndex != null
      ? `${fill(t.build.wallN, { n: selectedSurface.wallIndex + 1 })} · ${formatM2L(t, wallEdgeAreaM2(finishRoom, selectedSurface.wallIndex))}`
      : finishSurface === 'floor'
        ? formatM2L(t, finishRoom.areaM2)
        : null
    : null;

  return (
    <>
      <DesignSteps current={currentStep} />

      {/*
        From `lg` up the studio is the whole window under the header and the step strip
        (`data-flow-workspace`, app/globals.css): it takes exactly the height they leave, and the
        page has nothing to scroll.
      */}
      <div
        ref={setWorkspace}
        data-flow-workspace
        className={cn('relative w-full overflow-hidden bg-mist-light', fullscreen ? 'h-screen' : 'h-[calc(100vh-72px-48px)] min-h-[600px] lg:h-auto lg:min-h-0 lg:flex-1')}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onPointerDownCapture={(e) => {
          pressAt.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          // What is on the pointer is the fitting itself, ghosted and snapped to the wall
          // it would go on — the same thing a drag from the tray shows, and the same thing
          // carrying a piece of furniture shows. The armed tile is a tray away from where
          // the person is looking, so without this nothing on screen said what was coming.
          if (electricalArmed && view === '3d' && viewerApi && canvasLayer.current?.contains(e.target as Node)) {
            viewerApi.previewElectricalAt(electricalKind, e.clientX, e.clientY);
          }
        }}
        onPointerLeave={() => viewerApi?.clearElectricalPreview()}
        onClickCapture={onWorkspaceClick}
        data-tour="canvas"
      >
        {/* ---- canvas ---- */}
        <div ref={canvasLayer} className="absolute inset-0">
          {view === '2d' ? (
            // The sheet runs under everything, the way the scene does in 3D: the bars, the rail
            // and the tray float over it, and a plan is framed in what they leave of it.
            <PlanWorkspace
              tools={CATEGORY_TOOLS[category]}
              tool={boardTool}
              onTool={(tool) => {
                if (category === 'build') setBuildTool(tool);
                if (category === 'electric') setElectricalArmed(tool === 'electrical');
                if (category === 'technical') setTechnicalArmed(tool === 'technical');
                if (category === 'finishes') setFinishScope(tool === 'paint' ? (finishSurface === 'wall' ? 'strip' : 'cell') : 'room');
              }}
              paintScope={category === 'finishes' ? paintScopeOf(finishScope) : null}
              onPaint={onPaint}
              roomsOnly={category === 'finishes'}
              hideToolbar
              keyboardUndo={false}
              showTotals={false}
              hint={false}
              frameless
              // The board drags furniture only on a plan that moves it; the footprints show either way.
              furniture={canMove}
              locked={structureLocked}
              wallBuilding={wallBuilding}
              electricalKind={electricalKind}
              technicalKind={technicalKind}
              catalog={products}
              // The plan is white paper: the finishes show only while they are being laid.
              layers={{ furniture: true, dimensions: category === 'build', zones: category === 'finishes' }}
              height="100%"
              className="h-full"
              onRefused={(reason) => setRefused(reason === 'overlap' ? t.design.roomOverlapRefused : reason === 'railing' ? t.design.railingRefused : reason === 'onRailing' ? t.design.onRailingRefused : t.design.openingRefused)}
              onEscape={putToolsDown}
              onApi={setPlanApi}
            />
          ) : (
            <Viewer3D
              sceneKey={projectId}
              plan={plan}
              scene={scene}
              electrical={electrical}
              focusRoomId={focusRoomId}
              selectedItemId={selectedItemId}
              selectedElement={selectedElement}
              structureLocked={structureLocked}
              wallMode={wallMode}
              viewMode={view === 'walk' ? 'walk' : 'orbit'}
              editMode={editMode}
              daylightHour={DAYLIGHT_HOURS[daylight]}
              frameKey={planSerial}
              selectedOpeningId={selectedElement?.kind === 'opening' ? selectedElement.id : null}
              onMoveOpening={onMoveOpening}
              onResizeDecor={onDecorDragged}
              onResizeShower={(itemId, change) => gate('moveFurniture') && store.setShowerSize(itemId, change)}
              onMoveDecor={onMoveDecor}
              onSelectElement={onSelectElement}
              onOffsetWall={onOffsetWall}
              onMoveColumn={onMoveColumn}
              onMoveElectrical={onMoveElectrical}
              onHoverItem={onHoverItem}
              onSelectItem={onSelectItem}
              onSelectSurface={onSelectSurface}
              paintScope={category === 'finishes' ? paintScopeOf(finishScope) : null}
              onPaint={onPaint}
              onPlaceItem={onPlaceItem}
              lockItems={!canMove}
              onLockedDrag={onLockedDrag}
              carryingItemId={carryingItemId}
              onCarryPlaced={onCarryPlaced}
              onApi={onApi}
              className="h-full w-full"
            />
          )}
        </div>

        <StudioTopBar
          roomLabel={focusRoom ? focusRoom.name : t.design.wholeFlat}
          itemCount={visibleItems.length}
          saveState={saveState}
          view={view}
          onView={setView}
          wallMode={wallMode}
          onWallMode={setWallMode}
          onClear={() => gate('catalog') && setClearOpen(true)}
          daylight={daylight}
          onDaylight={setDaylight}
          onPhoto={view !== '2d' && viewerApi ? takePhoto : undefined}
          planLocks={{ walk: needs('walk'), photo: needs('renders'), clear: needs('catalog') }}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={store.undo}
          onRedo={store.redo}
          locked={structureLocked}
          onToggleLock={() => store.setStructureLocked(!structureLocked)}
          versionsOpen={versionsOpen}
          onVersions={() => setVersionsOpen((v) => !v)}
          onHelp={() => setTourOpen(true)}
          nextHref={budgetHref}
          nextLabel={t.build.budgetTitle}
          onNext={goToBudget}
        />

        {/* ---- the catalogue modal, folded to a chip while a piece from it is placed (the finishes' chip has the spot in its category) ---- */}
        {catalogBrowser === 'minimized' && !(finishCatalog === 'minimized' && category === 'finishes') && (
          <div className="pointer-events-auto absolute left-1/2 top-20 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-ink py-1 pl-3 pr-1 text-white shadow-float" data-tour="catalog-chip">
            <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="text-[11px] font-semibold">{t.design.catalogMinimized}</span>
            {catalogLast && <span className="max-w-[180px] truncate text-[11px] text-white/70">· {localizedName(locale, catalogLast)}</span>}
            <button type="button" onClick={() => setCatalogBrowser('open')} className="ml-1 h-6 rounded-full bg-lime px-2.5 text-[11px] font-bold text-ink transition-colors hover:bg-white">
              {t.design.catalogReopen}
            </button>
            <button type="button" onClick={() => setCatalogBrowser('closed')} aria-label={t.common.close} title={t.common.close} className="grid h-6 w-6 place-items-center rounded-full transition-colors hover:bg-white/15">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {finishCatalog === 'minimized' && category === 'finishes' && (
          <div className="pointer-events-auto absolute left-1/2 top-20 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-ink py-1 pl-3 pr-1 text-white shadow-float">
            <PaintBucket className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="text-[11px] font-semibold">{t.design.catalogMinimized}</span>
            {finishCatalogLast && <span className="max-w-[180px] truncate text-[11px] text-white/70">· {localizedName(locale, finishCatalogLast)}</span>}
            <button type="button" onClick={() => setFinishCatalog('open')} className="ml-1 h-6 rounded-full bg-lime px-2.5 text-[11px] font-bold text-ink transition-colors hover:bg-white">
              {t.design.catalogReopen}
            </button>
            <button type="button" onClick={() => setFinishCatalog('closed')} aria-label={t.common.close} title={t.common.close} className="grid h-6 w-6 place-items-center rounded-full transition-colors hover:bg-white/15">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* ---- left: the categories, the rooms beside them ---- */}
        <div data-board-edge="left" className={cn('pointer-events-none absolute left-4 top-20 z-20 hidden items-start gap-2 md:flex [&>*]:pointer-events-auto', trayShown ? 'bottom-[10.5rem]' : 'bottom-4')}>
          <CategoryRail category={category} trayOpen={trayShown} onCategory={pickCategory} badge={cost ? { budget: formatGEL(cost.grandTotal) } : undefined} />
          <div className="flex max-h-full w-[188px] flex-col gap-1 overflow-y-auto overscroll-contain rounded-2xl bg-bg-surface/95 p-2 shadow-glass backdrop-blur-xl" data-tour="rooms">
            <p className="px-2 pb-1 pt-1 text-[10px] font-bold uppercase tracking-wide text-ink-muted">{t.build.roomsInPlan}</p>
            <RoomRow label={t.design.wholeFlat} count={items.length} active={focusRoomId === null} onClick={() => store.setFocusRoom(null)} />
            {plan.rooms.map((room) => (
              <RoomRow key={room.id} label={room.name} count={itemsPerRoom.get(room.id) ?? 0} active={focusRoomId === room.id} onClick={() => store.setFocusRoom(room.id)} />
            ))}
          </div>
        </div>

        {refused && (
          <p role="alert" className="absolute left-4 top-[calc(5rem+2px)] z-30 rounded-xl border border-danger/40 bg-bg-surface px-3 py-2 text-xs font-medium text-danger shadow-glass md:left-[20.5rem]">
            {refused}
          </p>
        )}

        {/* ---- right panel: an overlay the full height of the studio; nothing under it moves ---- */}
        {showRightPanel && (
          <div data-board-edge="right" className={cn('pointer-events-auto absolute right-4 top-20 z-40 flex w-[360px] flex-col', itemsPanelOpen ? 'max-h-[calc(100%-6rem)]' : 'bottom-4')}>
            {versionsOpen ? (
              <FloatingPanel title={t.build.versions} subtitle={`${versionCount}`} onClose={() => setVersionsOpen(false)} className="h-full rounded-2xl">
                <VersionsPanel />
              </FloatingPanel>
            ) : selected && category !== 'finishes' && view !== '2d' ? (
              <FloatingPanel title={t.design.selectedItem} subtitle={archetypeLabel(selected.kind, locale)} onClose={() => store.selectItem(null)} className="h-full rounded-2xl">
                <SwapPanel
                  key={selected.id}
                  item={selected}
                  catalog={products}
                  styleId={styleId}
                  // A bigger piece that finds no room where the old one stood rides on the pointer;
                  // Escape brings the old one back.
                  onSwap={(product) => gate('catalog') && store.swapProduct(selected.id, product, { carry: view === '3d' })}
                  onRotate={rotateSelected}
                  // A hung piece faces out of its wall: no angle but its walls' (the turn buttons go round them).
                  onRotateTo={isWallHung(selected) ? undefined : rotateSelectedTo}
                  rotateBlocked={rotateBlocked}
                  onRemove={() => gate('catalog') && store.removeItem(selected.id)}
                  onMirror={() => gate('moveFurniture') && store.mirrorItem(selected.id)}
                  // The copy is in the hand until it is set down, as a piece off the shelf is.
                  onDuplicate={() => gate('catalog') && store.duplicateItem(selected.id, { carry: view === '3d' })}
                  onLock={(locked) => store.lockItem(selected.id, locked)}
                  onKitchenMaterial={isCustomKitchenItem(selected) ? (product) => gate('catalog') && store.setKitchenMaterial(selected.id, product) : undefined}
                  onVariant={(product, variantId) => gate('catalog') && store.setItemVariant(selected.id, product, variantId)}
                  onKitchenLength={isCustomKitchenItem(selected) ? (widthM) => gate('catalog') && store.setKitchenLength(selected.id, widthM) : undefined}
                  onKitchenToWall={isCustomKitchenItem(selected) ? () => gate('catalog') && store.stretchKitchenToWall(selected.id) : undefined}
                  onShower={selected.areaM ? (change) => gate('moveFurniture') && store.setShowerSize(selected.id, change) : undefined}
                  // What is built for it and is missing: its column, vanity, box, surround or glass.
                  onAddFitted={lacksHousing(selected, housedDecor) ? () => !!gate('catalog') && store.addFitted(selected.id, products) : undefined}
                  kitchenCorner={
                    selected.slot === 'kitchen_run' && isCustomKitchenItem(selected) && !selected.legOf
                      ? {
                          corner: kitchenLegOf(selected.id, items)?.legCorner ?? null,
                          legM: kitchenLegOf(selected.id, items) ? kitchenLegLength(kitchenLegOf(selected.id, items)!) : null,
                          onCorner: (corner) => !!gate('catalog') && store.setKitchenCorner(selected.id, corner),
                          onLeg: (lengthM) => !!gate('catalog') && store.setKitchenLegLength(selected.id, lengthM),
                        }
                      : undefined
                  }
                  swapLock={needs('catalog')}
                  moveLock={needs('moveFurniture')}
                  onLockedSwap={() => gate('catalog')}
                />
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
                    if (slid && piece?.wallIndex != null) onMoveDecor(selectedElement.id, { wallIndex: piece.wallIndex, ...slid });
                    else if (size.leftM == null) onResizeDecor(selectedElement.id, (p, r) => resizeDecor(p, r, size));
                  }}
                  onRemove={() => gate('catalog') && store.removeDecor(selectedElement.id)}
                />
              </FloatingPanel>
            ) : itemsPanelOpen ? (
              <div className="flex min-h-0 flex-col gap-2">
                <PicksPanel
                  rows={pickRows}
                  rooms={plan.rooms}
                  products={products}
                  onSelect={(id) => {
                    store.selectItem(id);
                    const room = items.find((i) => i.id === id)?.roomId;
                    if (room && focusRoomId && room !== focusRoomId) store.setFocusRoom(room);
                  }}
                  // On the pointer as from the shelf, in the room it was picked for — still the calculation's pick.
                  onPlace={(row, product) => {
                    store.beginAdd(product, row.roomId ?? focusRoomId, row.roomId);
                  }}
                />
                <FurnitureDrawer
                  items={items}
                  rooms={plan.rooms}
                  focusRoomId={focusRoomId}
                  selectedItemId={selectedItemId}
                  roomLabel={focusRoom ? focusRoom.name : t.design.wholeFlat}
                  onSelect={(id) => {
                    store.selectItem(id);
                    const room = items.find((i) => i.id === id)?.roomId;
                    if (room && focusRoomId && room !== focusRoomId) store.setFocusRoom(room);
                  }}
                  onRemove={(id) => gate('catalog') && store.removeItem(id)}
                />
              </div>
            ) : selectedElement && selectedElement.kind !== 'room' ? (
              <FloatingPanel title={elementTitle(selectedElement.kind, t)} onClose={() => store.selectElement(null)} className="h-full rounded-2xl">
                <ElementInspector plan={plan} electrical={electrical} finishes={finishes} selection={selectedElement} actions={inspectorActions} locked={structureLocked} catalog={products} styleId={styleId} wallBuilding={wallBuilding} className="border-0" />
                {selectedElement.kind === 'zone' && (
                  <div className="mt-3">
                    <FinishPanel roomId={selectedElement.roomId} surface="floor" rooms={plan.rooms} catalog={products} styleId={styleId} finishes={finishes} onRoom={(id) => store.setFocusRoom(id)} onPick={(surface, product) => (surface === 'floor' ? gate('catalog') && store.updateFinishZone(selectedElement.roomId, selectedElement.id, { product }) : pickFinish(surface, product))} />
                  </div>
                )}
              </FloatingPanel>
            ) : null}
          </div>
        )}

        {/* ---- bottom: the open category's tray, centred on the canvas ---- */}
        <div className="pointer-events-none absolute bottom-4 left-4 right-4 z-20 flex flex-col items-center gap-2">
          {(trayShown || boardHint) && (
            <div data-board-edge="bottom" className="pointer-events-auto relative w-full max-w-[880px]">
              {/*
                The hint and the tight-passage warning *float above* the tray rather than
                stacking with it: in the column they pushed the tray down and ate a strip of
                the canvas even when they said nothing new. Each tray carries its own hint
                for the tool in hand, so this one only speaks for the states no tray can —
                carrying a piece, walking, a fitting armed — and, in 2D, for the board: its
                hint for the tool in hand stands here, over the sheet that runs under the tray,
                folded or not.
              */}
              <div className="pointer-events-none absolute bottom-full left-0 right-0 mb-1.5 hidden flex-col items-center gap-1 md:flex">
                {transientHint && <p className="max-w-full truncate rounded-full bg-ink px-3 py-1 text-[11px] font-medium text-white">{transientHint}</p>}
                {boardHint && <p className="max-w-full rounded-xl bg-ink px-3 py-1 text-center text-[11px] font-medium leading-snug text-white">{boardHint}</p>}
                {visibleItems.some((i) => tightSpots.has(i.id)) && view !== '2d' && (
                  <p className="flex max-w-full items-center gap-1.5 rounded-full bg-sun px-2.5 py-0.5 text-[10px] font-bold text-ink">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span className="truncate">{t.design.tightPassageHint}</span>
                  </p>
                )}
                {/* Calculator picks left out of the 3D, or moved to another room: once, until the person opens the list. */}
                {!picksNoticeSeen && (unplacedPicks > 0 || movedPicks > 0) && !(category === 'furniture' && itemsPanelOpen) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPicksNoticeSeen(true);
                      setCategory('furniture');
                      store.selectItem(null);
                      store.selectElement(null);
                    }}
                    className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full bg-sun px-2.5 py-0.5 text-[10px] font-bold text-ink"
                  >
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span className="truncate">{unplacedPicks > 0 ? t.design.picksNotice.replace('{n}', String(unplacedPicks)) : t.design.picksMovedNotice.replace('{n}', String(movedPicks))}</span>
                  </button>
                )}
                {/* The design rules' warnings for the room in focus (or the flat): a WC facing the door, a bed squeezed, a radiator blocked… */}
                <RuleWarnings plan={plan} items={items} electrical={electrical} roomId={focusRoom?.id ?? null} onSelectItem={(id) => store.selectItem(id)} />
              </div>
              {trayShown && (
                <Tray>
                  {category === 'build' && <BuildTray tool={buildTool} onTool={pickBuildTool} thicknessM={thicknessM} onThickness={(m) => { setThicknessM(m); store.setPlanDefaults({ wallThicknessM: m }); }} locked={structureLocked} onUnlock={() => store.setStructureLocked(false)} onLock={() => store.setStructureLocked(true)} />}
                  {category === 'furniture' && (
                    <FurnitureTray
                      catalog={products}
                      shelf={shelf}
                      styleId={styleId}
                      roomLabel={focusRoom?.name ?? t.design.wholeFlat}
                      roomType={focusShelfType}
                      onPick={pickProduct}
                      onDragProduct={onDragProduct}
                      onOpenCatalog={() => setCatalogBrowser('open')}
                      onAddOwn={() => gate('ownItems') && setOwnDialogOpen(true)}
                      locks={{ catalog: needs('catalog'), own: needs('ownItems') }}
                    />
                  )}
                  {category === 'electric' && (
                    <ElectricTray
                      kind={electricalKind}
                      onKind={setElectricalKind}
                      armed={electricalArmed}
                      onArm={setElectricalArmed}
                      onSuggest={() => store.suggestElectrical(products)}
                      onClear={store.clearElectrical}
                      lightsOn={lightsOn}
                      counts={electricalCounts}
                      onDragKind={(kind) => {
                        setDraggingKind(kind);
                        if (!kind) viewerApi?.clearElectricalPreview();
                      }}
                    />
                  )}
                  {category === 'technical' && (
                    <TechnicalTray
                      kind={technicalKind}
                      onKind={setTechnicalKind}
                      armed={technicalArmed}
                      onArm={(armed: boolean) => {
                        setTechnicalArmed(armed);
                        if (armed && view !== '2d') setView('2d');
                      }}
                      counts={technicalCounts}
                      onAuto={generateTechnical}
                      // The works are one of the technical checks: here for a renovation, on the technical step otherwise.
                      onWorks={technicalHere ? () => setChecksOpen({ at: 'works', goingOn: false }) : undefined}
                      stepHref={technicalCheckHref(projectId, 'works')}
                    />
                  )}
                  {category === 'finishes' && (
                    <FinishesTray
                      surface={finishSurface}
                      onSurface={chooseFinishSurface}
                      scope={finishScope}
                      onScope={setFinishScope}
                      hasWall={hasSelectedWall}
                      roomName={finishRoom?.name ?? null}
                      areaLabel={finishArea}
                      options={finishShelfOptions}
                      currentId={currentFinishId}
                      onPick={(product) => pickFinish(finishSurface, product)}
                      canClear={canClearPartial}
                      onClear={() => finishRoom && !trimSurface && gate('catalog') && store.clearPartialFinishes(finishRoom.id, finishSurface === 'wall' ? 'wall' : 'floor')}
                      flat={view === '2d'}
                      styleId={styleId}
                      onOpenCatalog={() => setFinishCatalog('open')}
                      emptyHint={trimSurface && finishRoom && !hasTrims(finishRoom) ? t.design.trimNoneOnBalcony : null}
                      locked={needs('catalog')}
                    />
                  )}
                  {category === 'budget' && cost && <BudgetTray cost={cost} />}
                </Tray>
              )}
            </div>
          )}
        </div>

        {/* ---- help and zoom ---- */}
        {/* In the bottom corner, beside the tray (it is 880 px at most, centred) wherever the
            window leaves room for the column; a narrower window lifts them over it. Open, the
            card is what the person is reading, so it goes above the right panel. */}
        <div data-board-edge="right" className={cn('pointer-events-auto absolute bottom-4 right-4 flex flex-col items-end gap-2', navOpen ? 'z-50' : 'z-30', trayShown && 'max-[1039px]:bottom-[9.5rem]')}>
          <NavHelp walking={view === 'walk'} onTour={() => setTourOpen(true)} open={navOpen} onOpenChange={setNavOpen} />
          {/* The same buttons zoom the 2D sheet (its scale goes the other way from the camera's distance). */}
          <ZoomControls
            onZoom={(f) => (view === '2d' ? planApi?.zoom(1 / f) : viewerApi?.zoom(f))}
            onReset={() => (view === '2d' ? planApi?.fit() : viewerApi?.reset())}
            onFocus={view === '2d' ? () => planApi?.focus() : undefined}
            onFullscreen={toggleFullscreen}
            fullscreen={fullscreen}
            disabled={view === '2d' ? !planApi : view !== '3d' || !viewerApi}
          />
        </div>

        {checksOpen && (
          <TechnicalChecksDialog
            open
            onOpenChange={(open) => !open && setChecksOpen(null)}
            at={checksOpen.at}
            onAt={(at) => setChecksOpen((c) => (c ? { ...c, at } : c))}
            finish={
              checksOpen.goingOn
                ? {
                    label: t.build.budgetTitle,
                    onFinish: () => {
                      setChecksOpen(null);
                      router.push(budgetHref);
                    },
                  }
                : { label: t.build.checksFinish, onFinish: () => setChecksOpen(null) }
            }
          />
        )}

        <HoverCard ref={hoverCard} />
        <TutorialOverlay open={tourOpen} onClose={() => setTourOpen(false)} container={workspaceEl} onStep={onTourStep} />
      </div>

      {/*
        Emptying the flat is one click away from everything else on the bar, and it cannot be
        undone by looking for the furniture again — so it asks, and version 01 (the flat as
        the studio found it) is there to go back to either way.
      */}
      <Dialog open={clearOpen} onOpenChange={setClearOpen}>
        <DialogContent>
          <DialogHeader>
            <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-danger/10 text-danger">
              <Eraser className="h-6 w-6" />
            </div>
            <DialogTitle className="text-center">{t.build.emptyRooms}</DialogTitle>
            <DialogDescription className="text-center">{t.build.emptyRoomsConfirm}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="outline" onClick={() => setClearOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="ink"
              onClick={() => {
                store.clearDesign();
                setClearOpen(false);
              }}
            >
              <Eraser className="h-4 w-4" />
              {t.build.emptyRooms}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <CatalogBrowser
        open={catalogBrowser === 'open'}
        onOpenChange={(next) => setCatalogBrowser(next ? 'open' : 'closed')}
        catalog={products}
        shelf={shelf}
        styleId={styleId}
        focusRoom={focusShelfType}
        roomLabel={focusRoom?.name ?? t.design.wholeFlat}
        state={catalogState}
        onState={setCatalogState}
        placeMode={view}
        onPlace={placeFromCatalog}
        onAddOwn={() => gate('ownItems') && setOwnDialogOpen(true)}
      />

      <FinishCatalog
        open={finishCatalog === 'open'}
        onOpenChange={(next) => setFinishCatalog(next ? 'open' : 'closed')}
        catalog={products}
        shelf={shelf}
        styleId={styleId}
        surface={finishSurface}
        onSurface={chooseFinishSurface}
        scope={finishScope}
        onScope={setFinishScope}
        hasWall={hasSelectedWall}
        flat={view === '2d'}
        room={finishRoom}
        areaLabel={finishArea}
        currentId={currentFinishId}
        state={finishCatalogState}
        onState={setFinishCatalogState}
        onPick={pickFromFinishCatalog}
      />

      <OwnModelDialog
        open={ownDialogOpen}
        onOpenChange={setOwnDialogOpen}
        onCreated={(product) => {
          // The catalogue now lists it for this person; a model goes straight on the pointer.
          void refreshDesignCatalog();
          if (product.model3dUrl && view !== 'walk') store.beginAdd(product, focusRoomId);
        }}
      />

      <PhotoDialog shot={shot} open={photoOpen} onOpenChange={setPhotoOpen} ensureSaved={ensureSaved} />
    </>
  );
}


function elementTitle(kind: NonNullable<ReturnType<typeof useDesignStore.getState>['selectedElement']>['kind'], t: ReturnType<typeof useT>): string {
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

function RoomRow({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium transition-colors', active ? 'bg-lime font-bold text-ink' : 'text-ink-soft hover:bg-mist-light hover:text-ink')}
    >
      <span className="truncate">{label}</span>
      <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums', active ? 'bg-ink text-white' : 'bg-mist-light text-ink-muted')}>{count}</span>
    </button>
  );
}

/** While three.js itself arrives: the same screen the viewer then counts the flat's files on (`SceneLoading`). */
function ViewerFallback() {
  return (
    <div className="relative h-full w-full">
      <SceneLoading />
    </div>
  );
}
