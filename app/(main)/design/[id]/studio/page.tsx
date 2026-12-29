'use client';

import { effectiveSplit } from '@/lib/design/plan/studio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { LayoutGrid, PaintBucket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DesignSteps } from '@/components/design/DesignSteps';
import { HoverCard, type HoverCardHandle } from '@/components/design/HoverCard';
import { PhotoDialog, type StudioShot } from '@/components/design/PhotoDialog';
import { ZoomControls, type StudioView } from '@/components/design/StudioControls';
import { PlanWorkspace } from '@/components/plan/PlanWorkspace';
import { CategoryRail, Tray, type StudioCategory } from '@/components/studio/BuildBar';
import { FurnitureTray } from '@/components/studio/FurnitureTray';
import { CatalogBrowser } from '@/components/studio/CatalogBrowser';
import { CatalogChip } from '@/components/studio/CatalogChip';
import { OwnModelDialog } from '@/components/studio/OwnModelDialog';
import { initialCatalogBrowserState, type CatalogBrowserState } from '@/lib/design/products/catalogBrowser';
import { BuildTray, BudgetTray, ElectricTray, firstFinishScope, paintScopeOf } from '@/components/studio/Trays';
import { StudioTopBar } from '@/components/studio/StudioTopBar';
import { toolHint } from '@/components/plan/PlanToolbar';
import { TutorialOverlay, tutorialSeen } from '@/components/studio/TutorialOverlay';
import { NavHelp } from '@/components/studio/NavHelp';
import { StudioRooms } from '@/components/studio/StudioRooms';
import { StudioHints } from '@/components/studio/StudioHints';
import { StudioRightPanel } from '@/components/studio/StudioRightPanel';
import { StudioPlacedList } from '@/components/studio/StudioPlacedList';
import { StudioFinishCatalog, StudioFinishesTray } from '@/components/studio/StudioFinishes';
import { ClearRoomsDialog } from '@/components/studio/ClearRoomsDialog';
import { useStudioUpkeep } from '@/components/studio/useStudioUpkeep';
import { usePickRows } from '@/components/studio/usePickRows';
import { useWorkspaceFullscreen } from '@/components/studio/useWorkspaceFullscreen';
import { useStudioFinishes } from '@/components/studio/useStudioFinishes';
import { useDecorEditing } from '@/components/studio/useDecorEditing';
import { useTrayDrag } from '@/components/studio/useTrayDrag';
import { useItemTurning } from '@/components/studio/useItemTurning';
import { useFittingPlacement } from '@/components/studio/useFittingPlacement';
import { useStudioKeys } from '@/components/studio/useStudioKeys';
import { useShallow } from 'zustand/react/shallow';
import { useDesignActions, useDesignStore } from '@/store/designStore';
import { useDesignCatalog, refreshDesignCatalog } from '@/hooks/useDesignCatalog';
import { useRateBook } from '@/hooks/useRateBook';
import { useLocale, useT } from '@/lib/i18n/client';
import { priceScene } from '@/lib/design/budget/pricing';
import { buildsPartitions } from '@/lib/design/plan/partitions';
import { effectivePhases } from '@/lib/design/technical/technical';
import { saveDesign } from '@/store/saveDesign';
import { DAYLIGHT_HOURS, type DaylightPreset } from '@/lib/design3d/daylight';
import { designStepHref } from '@/lib/design/steps';
import { StudioTechnicalChecks, StudioTechnicalTray } from '@/components/studio/StudioTechnical';
import { useStudioTechnical } from '@/components/studio/useStudioTechnical';
import { HandedOverStudio } from '@/components/studio/HandedOverStudio';
import { useProjectId } from '@/components/projects/ProjectGate';
import { formatGEL, cn } from '@/lib/utils';
import { tightSpotsByItem, type TightSpot } from '@/lib/design/layout/clearance';
import { DEFAULT_WALL_MODE, type WallMode } from '@/lib/design3d/wallMode';
import type { EditorTool, PlanEditorApi } from '@/components/plan/PlanEditor';
import type { ElectricalKind, PlacedItem, Vec2 } from '@/lib/design/types';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { ViewerApi, EditMode, Viewer3DProps } from '@/components/design/Viewer3D';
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

const CATEGORY_MODE: Record<StudioCategory, EditMode> = { build: 'build', furniture: 'furniture', electric: 'electrical', technical: 'build', finishes: 'finishes', budget: 'furniture' };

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

  useStudioUpkeep({ plan, items, electrical, pendingPicks, projectId, products, store });

  const pickRows = usePickRows({ calculatorPicks, pendingPicks, items, generation });
  const unplacedPicks = pickRows.filter((row) => row.state === 'unplaced' && row.reason === 'no_fit').length;
  const movedPicks = pickRows.filter((row) => row.state === 'moved').length;
  const [picksNoticeSeen, setPicksNoticeSeen] = useState(false);

  const [view, setViewState] = useState<StudioView>('3d');
  /** The walk-through is Professional's: the switch and the 3 key open the upgrade instead. */
  const setView = useCallback((next: StudioView) => {
    if (next === 'walk' && !gate('walk')) return;
    setViewState(next);
  }, [gate]);
  const [category, setCategory] = useState<StudioCategory>(() => (searchParams.get('tool') === 'finishes' ? 'finishes' : 'furniture'));
  // The finishes step is this page with `?tool=finishes`: a link to it opens their tray.
  const query = searchParams.toString();
  const [seenQuery, setSeenQuery] = useState(query);
  if (seenQuery !== query) {
    setSeenQuery(query);
    if (searchParams.get('tool') === 'finishes') setCategory('finishes');
  }
  const [trayOpen, setTrayOpen] = useState(true);
  const [buildTool, setBuildTool] = useState<EditorTool>('select');
  const [thicknessM, setThicknessM] = useState(plan?.wallThicknessM ?? 0.12);
  const [wallMode, setWallMode] = useState<WallMode>(DEFAULT_WALL_MODE);
  const [daylight, setDaylight] = useState<DaylightPreset>('noon');
  const [versionsOpen, setVersionsOpen] = useState(false);
  // The tour, once, when the studio is first seen (the page renders in the browser only: `ProjectGate`).
  const [tourOpen, setTourOpen] = useState(() => !!plan && !tutorialSeen());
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
  /** The dialog for a piece of the person's own. */
  const [ownDialogOpen, setOwnDialogOpen] = useState(false);
  const hoverCard = useRef<HoverCardHandle>(null);
  const [viewerApi, setViewerApi] = useState<ViewerApi | null>(null);
  /** The 2D board's controls while it is the view: the carried piece follows a drag through it. */
  const [planApi, setPlanApi] = useState<PlanEditorApi | null>(null);
  const technical = useStudioTechnical({ plan, homeState, mode, projectId, products, setCategory, setTrayOpen, store });
  const { technicalArmed, setTechnicalArmed } = technical;
  /** The category, readable from the viewer's long-lived callbacks. */
  const categoryRef = useRef(category);
  useEffect(() => {
    categoryRef.current = category;
  }, [category]);

  useEffect(() => {
    // A studio with no plan is the "upload one first" card; claiming step 5 there would
    // make the journey's resume send people back to it for ever.
    const ready = (useDesignStore.getState().plan?.rooms.length ?? 0) > 0;
    if (ready) store.setStep(searchParams.get('tool') === 'finishes' ? 6 : 5);
    // Only the query parameter matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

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
  const { workspaceEl, setWorkspace, fullscreen, toggleFullscreen } = useWorkspaceFullscreen();

  const finishing = useStudioFinishes({ plan, finishes, styleId, focusRoomId, products, view, categoryRef, setTrayOpen, gate, store });
  const { finishSurface, finishScope, setFinishScope, setBrush, setSelectedSurface, finishCatalog, setFinishCatalog, onPaint } = finishing;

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
    [store, setSelectedSurface]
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
  const onResizeShower = useCallback<NonNullable<Viewer3DProps['onResizeShower']>>((itemId, change) => gate('moveFurniture') && store.setShowerSize(itemId, change), [gate, store]);
  const onMoveOpening = useCallback((roomId: string, openingId: string, tt: number) => store.moveOpening(roomId, openingId, tt), [store]);
  const decorEditing = useDecorEditing({ plan, decor, items, gate, store });

  const { pickProduct, onDragProduct, onDragKind, onDragOver, onDragLeave, onDrop } = useTrayDrag({ carryingItemId, focusRoomId, products, view, viewerApi, planApi, canCatalog, gate, setRefused, store });
  const turning = useItemTurning({ plan, items, selectedItemId, carryingItemId, selected, view, viewerApi, planApi, gate, store });
  const { electricalKind, setElectricalKind, electricalArmed, setElectricalArmed, canvasLayer, onWorkspaceClick, onWorkspacePress, onWorkspaceMove } = useFittingPlacement({ products, view, viewerApi, setRefused, store });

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
  }, [setElectricalArmed, setTechnicalArmed, setBrush]);

  const disarm = useCallback(() => {
    setSelectedSurface(null);
    setElectricalArmed(false);
    setTechnicalArmed(false);
  }, [setSelectedSurface, setElectricalArmed, setTechnicalArmed]);
  useStudioKeys({ items, selectedItemId, selectedElement, carryingItemId, focusRoomId, structureLocked, view, setView, catalogBrowser, finishCatalog, rotateSelected: turning.rotateSelected, disarm, putToolsDown, gate, store });

  /** How many fittings of each kind are placed, for the tray's tiles. */
  const electricalCounts = useMemo(() => {
    const counts: Partial<Record<ElectricalKind, number>> = {};
    for (const point of electrical) counts[point.kind] = (counts[point.kind] ?? 0) + 1;
    return counts;
  }, [electrical]);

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

  const focusRoom = plan.rooms.find((r) => r.id === focusRoomId) ?? null;
  // The shelf opens on a studio as the half picked out on the board, the living half otherwise.
  const focusShelfType = focusRoom?.type === 'studio' ? (effectiveSplit(focusRoom).parts[selectedRoomPart?.roomId === focusRoom.id ? selectedRoomPart.part : 1]) : (focusRoom?.type ?? null);
  const visibleItems = focusRoom ? items.filter((i) => i.roomId === focusRoom.id) : items;
  const tightSpots: Map<string, TightSpot> = tightSpotsByItem(plan.rooms, items);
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

  const takePhoto = () => {
    if (!viewerApi || !gate('renders')) return;
    const dataUrl = viewerApi.screenshot();
    if (!dataUrl) return;
    setShot({ dataUrl, roomName: focusRoom?.name ?? null, camera: viewerApi.cameraPose() });
    setPhotoOpen(true);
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

  // The tool in hand on the 2D board, from the open category: the build tool, an armed fitting
  // or technical point, the brush — else the pointer. Its hint floats above the tray.
  const boardTool: EditorTool = category === 'build' ? buildTool : category === 'electric' ? (electricalArmed ? 'electrical' : 'select') : category === 'technical' ? (technicalArmed ? 'technical' : 'select') : category === 'finishes' && finishing.painting ? 'paint' : 'select';
  const boardHint = view === '2d' ? toolHint(t, boardTool, structureLocked) : null;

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
        onPointerDownCapture={onWorkspacePress}
        onPointerMove={onWorkspaceMove}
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
              technicalKind={technical.technicalKind}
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
              onResizeDecor={decorEditing.onDecorDragged}
              onResizeShower={onResizeShower}
              onMoveDecor={decorEditing.onMoveDecor}
              onSelectElement={onSelectElement}
              onOffsetWall={onOffsetWall}
              onMoveColumn={onMoveColumn}
              onMoveElectrical={onMoveElectrical}
              onHoverItem={onHoverItem}
              onSelectItem={onSelectItem}
              onSelectSurface={finishing.onSelectSurface}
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
          nextHref={technical.budgetHref}
          nextLabel={t.build.budgetTitle}
          onNext={technical.goToBudget}
        />

        {/* ---- the catalogue modal, folded to a chip while a piece from it is placed (the finishes' chip has the spot in its category) ---- */}
        {catalogBrowser === 'minimized' && !(finishCatalog === 'minimized' && category === 'finishes') && (
          <CatalogChip icon={LayoutGrid} last={catalogLast} onOpen={() => setCatalogBrowser('open')} onClose={() => setCatalogBrowser('closed')} tour="catalog-chip" />
        )}
        {finishCatalog === 'minimized' && category === 'finishes' && <CatalogChip icon={PaintBucket} last={finishing.finishCatalogLast} onOpen={() => setFinishCatalog('open')} onClose={() => setFinishCatalog('closed')} />}

        {/* ---- left: the categories, the rooms beside them ---- */}
        <div data-board-edge="left" className={cn('pointer-events-none absolute left-4 top-20 z-20 hidden items-start gap-2 md:flex [&>*]:pointer-events-auto', trayShown ? 'bottom-[10.5rem]' : 'bottom-4')}>
          <CategoryRail category={category} trayOpen={trayShown} onCategory={pickCategory} badge={cost ? { budget: formatGEL(cost.grandTotal) } : undefined} />
          <StudioRooms rooms={plan.rooms} items={items} focusRoomId={focusRoomId} onFocus={store.setFocusRoom} />
        </div>

        {refused && (
          <p role="alert" className="absolute left-4 top-[calc(5rem+2px)] z-30 rounded-xl border border-danger/40 bg-bg-surface px-3 py-2 text-xs font-medium text-danger shadow-glass md:left-[20.5rem]">
            {refused}
          </p>
        )}

        {/* ---- right panel: an overlay the full height of the studio; nothing under it moves ---- */}
        {showRightPanel && (
          <StudioRightPanel
            plan={plan}
            scene={scene}
            products={products}
            view={view}
            category={category}
            selected={selected}
            selectedElement={selectedElement}
            structureLocked={structureLocked}
            versionsOpen={versionsOpen}
            versionCount={versionCount}
            onCloseVersions={() => setVersionsOpen(false)}
            itemsPanelOpen={itemsPanelOpen}
            wallBuilding={wallBuilding}
            turning={turning}
            decorEditing={decorEditing}
            onPickFinish={finishing.pickFinish}
            onRefused={setRefused}
            gate={gate}
            needs={needs}
          >
            <StudioPlacedList pickRows={pickRows} items={items} rooms={plan.rooms} products={products} focusRoomId={focusRoomId} selectedItemId={selectedItemId} roomLabel={focusRoom ? focusRoom.name : t.design.wholeFlat} gate={gate} />
          </StudioRightPanel>
        )}

        {/* ---- bottom: the open category's tray, centred on the canvas ---- */}
        <div className="pointer-events-none absolute bottom-4 left-4 right-4 z-20 flex flex-col items-center gap-2">
          {(trayShown || boardHint) && (
            <div data-board-edge="bottom" className="pointer-events-auto relative w-full max-w-[880px]">
              <StudioHints
                transientHint={transientHint}
                boardHint={boardHint}
                tight={visibleItems.some((i) => tightSpots.has(i.id)) && view !== '2d'}
                picks={!picksNoticeSeen && !(category === 'furniture' && itemsPanelOpen) ? { unplaced: unplacedPicks, moved: movedPicks } : null}
                onOpenPicks={() => {
                  setPicksNoticeSeen(true);
                  setCategory('furniture');
                  store.selectItem(null);
                  store.selectElement(null);
                }}
                plan={plan}
                items={items}
                electrical={electrical}
                roomId={focusRoom?.id ?? null}
                onSelectItem={(id) => store.selectItem(id)}
              />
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
                      onDragKind={onDragKind}
                    />
                  )}
                  {category === 'technical' && <StudioTechnicalTray technical={technical} view={view} onView={setView} />}
                  {category === 'finishes' && <StudioFinishesTray finishing={finishing} styleId={styleId} view={view} gate={gate} needs={needs} />}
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

        <StudioTechnicalChecks technical={technical} />

        <HoverCard ref={hoverCard} />
        <TutorialOverlay open={tourOpen} onClose={() => setTourOpen(false)} container={workspaceEl} onStep={onTourStep} />
      </div>

      <ClearRoomsDialog open={clearOpen} onOpenChange={setClearOpen} onConfirm={() => store.clearDesign()} />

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

      <StudioFinishCatalog finishing={finishing} products={products} shelf={shelf} styleId={styleId} view={view} />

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

/** While three.js itself arrives: the same screen the viewer then counts the flat's files on (`SceneLoading`). */
function ViewerFallback() {
  return (
    <div className="relative h-full w-full">
      <SceneLoading />
    </div>
  );
}
