'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  HIDDEN_LAYER,
  OPENING_SLAB_NAME,
  buildElectrical,
  buildEquipment,
  buildRadiators,
  buildRoomShells,
  disposeOwnedGeometry,
  releaseGhostMaterials,
  releaseVariantMaterials,
  syncPlacedItems,
  visibleRoomIds,
  type SceneUserData,
} from '@/lib/design3d/buildScene';
import { hangingLampsKey, nightLights, type HangingLamp } from '@/lib/design3d/buildStructure';
import { releaseCachedModels } from '@/lib/design3d/modelLoader';
import { StyleMaterials } from '@/lib/design3d/materials';
import { buildDecor, releaseDecorMaterials } from '@/lib/design3d/decor';
import { buildShowerGlass, releaseShowerGlassMaterials } from '@/lib/design3d/showerGlass';
import { makeShowerHandles } from '@/lib/design3d/showerHandles';
import { makeDecorHandles } from '@/lib/design3d/decorHandles';
import { adoptHoused, joineryObstacles } from '@/lib/design/decor/housing';
import type { getStyle } from '@/lib/design/styles';
import type { DesignScene, ElectricalPoint, FloorPlan } from '@/lib/design/types';

interface SceneGroupsInput {
  plan: FloorPlan;
  scene: DesignScene;
  style: ReturnType<typeof getStyle>;
  electrical: ElectricalPoint[];
  walking: boolean;
  focusRoomId: string | null;
  editingOpenings: boolean;
  selectedOpeningId: string | null;
  invalidate: () => void;
  onBuilt?: () => void;
}

/**
 * The scene graph: a group for each kind of thing in the flat, each built from exactly what it
 * depends on and disposed as it is replaced, and the furniture reconciled into one long-lived group.
 */
export function useSceneGroups({ plan, scene, style, electrical, walking, focusRoomId, editingOpenings, selectedOpeningId, invalidate, onBuilt }: SceneGroupsInput) {
  // One material factory per style; disposed when the style changes or the viewer unmounts.
  const materials = useMemo(() => new StyleMaterials(style), [style]);
  useEffect(() => () => materials.dispose(), [materials]);
  // The page-wide caches let go of this renderer as the view goes (`gpuRelease.ts`): they hold a
  // dispose listener of every renderer that drew them, and through it the whole old flat.
  useEffect(
    () => () => {
      releaseCachedModels();
      releaseGhostMaterials();
      releaseDecorMaterials();
      releaseVariantMaterials();
      releaseShowerGlassMaterials();
    },
    []
  );

  // The electrical layer's fittings, rebuilt when the layer or the plan changes; the lights
  // that are switched on become point lights below.
  const shellOptions = useMemo(
    () => ({
      // Inside the flat you want the ceiling; from outside you want to see in.
      showCeiling: walking,
      onlyRoomId: walking ? null : focusRoomId,
    }),
    [walking, focusRoomId]
  );
  // With one room in focus the others are gone — their fittings, lights and warnings too.
  const roomFilter = useMemo(() => visibleRoomIds(plan, shellOptions), [plan, shellOptions]);
  // The fittings read only where the hanging lamps hang, so moving the rest of the furniture
  // leaves them as they are.
  const lampsKey = hangingLampsKey(scene.items);
  const hangingLamps = useMemo(() => JSON.parse(lampsKey) as HangingLamp[], [lampsKey]);
  const electricalGroup = useMemo(() => buildElectrical(plan, electrical, materials, { rooms: roomFilter, hangingLamps, decor: scene.decor }), [plan, electrical, materials, roomFilter, hangingLamps, scene.decor]);
  useEffect(() => () => disposeOwnedGeometry(electricalGroup), [electricalGroup]);
  // After dusk: a light per room, its switched-on fittings merged (`nightLights`, gotcha 25).
  const roomLights = useMemo(() => nightLights(plan, electrical, roomFilter), [plan, electrical, roomFilter]);
  // The radiators hang on the plan's technical points; they change with the plan alone.
  const radiatorGroup = useMemo(() => buildRadiators(plan, style, roomFilter), [plan, style, roomFilter]);
  // Its sections are instanced runs, whose per-section buffers go with the group.
  useEffect(() => () => disposeOwnedGeometry(radiatorGroup), [radiatorGroup]);
  // So does the equipment bought for them: the panel, the boiler, the air conditioners, hoods and fans, the drains.
  const equipmentGroup = useMemo(() => buildEquipment(plan, roomFilter), [plan, roomFilter]);
  // A boiler's cupboard is built in code, its boxes its own.
  useEffect(() => () => disposeOwnedGeometry(equipmentGroup), [equipmentGroup]);

  // The joinery and boxes as floor the furniture keeps out of when it is moved (`joineryObstacles`).
  // Read with each housing naming its furniture (`adoptHoused`), so a design saved before they did lets a WC stand at its box.
  const joinery = useMemo(() => joineryObstacles(adoptHoused(scene.decor ?? [], scene.items, plan.rooms), plan.rooms), [scene.decor, scene.items, plan.rooms]);
  // The custom wall decor, rebuilt when it, the plan or the rooms in view change — not with the furniture.
  const decorGroup = useMemo(() => buildDecor(plan, scene.decor, roomFilter), [plan, scene.decor, roomFilter]);
  useEffect(() => () => disposeOwnedGeometry(decorGroup), [decorGroup]);
  // The showers' trays and glass, rebuilt with the furniture (a few boxes a shower).
  const showerGlassGroup = useMemo(() => buildShowerGlass(plan, scene.items, roomFilter), [plan, scene.items, roomFilter]);
  useEffect(() => () => disposeOwnedGeometry(showerGlassGroup), [showerGlassGroup]);
  // The selected wall decor piece's arrows, to resize it (`decorHandles`): one group for the viewer's life.
  const decorHandles = useMemo(() => makeDecorHandles(), []);
  useEffect(() => () => disposeOwnedGeometry(decorHandles), [decorHandles]);
  // The selected shower's arrows, to resize its tray and glass (`showerHandles`).
  const showerHandles = useMemo(() => makeShowerHandles(), []);
  useEffect(() => () => disposeOwnedGeometry(showerHandles), [showerHandles]);

  // The room shells change only with the plan, the finishes or the style — not with furniture.
  const shell = useMemo(
    () => buildRoomShells(plan, scene.finishes, style, materials, shellOptions),
    [plan, scene.finishes, style, materials, shellOptions]
  );
  useEffect(() => () => disposeOwnedGeometry(shell), [shell]);
  // The finishes the new shells no longer wear — a tile painted over, a room out of focus a
  // while — are let go with their maps; every tile tried used to stay on the GPU all session.
  useEffect(() => {
    const worn = new Set<THREE.Material>();
    shell.traverse((child) => {
      if (child instanceof THREE.Mesh) for (const material of Array.isArray(child.material) ? child.material : [child.material]) worn.add(material);
    });
    materials.releaseUnused(worn);
  }, [shell, materials]);

  // In openings mode every door and window wears its translucent slab — the handle to
  // grab — and the selected one is a shade stronger. Off the mode they leave the raycast
  // layer entirely, so they can never sit between the pointer and a sofa.
  useEffect(() => {
    shell.traverse((child) => {
      if (child.name !== OPENING_SLAB_NAME || !(child instanceof THREE.Mesh)) return;
      const data = child.parent?.userData as SceneUserData | undefined;
      const selected = !!selectedOpeningId && data?.openingId === selectedOpeningId;
      child.layers.set(editingOpenings ? 0 : HIDDEN_LAYER);
      (child.material as THREE.MeshBasicMaterial).opacity = selected ? 0.55 : 0.28;
    });
    invalidate();
  }, [shell, editingOpenings, selectedOpeningId, invalidate]);

  // The furniture lives in one long-lived group that is reconciled against the item list.
  const itemsGroup = useMemo(() => {
    const group = new THREE.Group();
    group.name = 'items';
    return group;
  }, []);
  useLayoutEffect(() => {
    syncPlacedItems(itemsGroup, scene.items, visibleRoomIds(plan, shellOptions));
    invalidate();
  }, [itemsGroup, scene.items, plan, shellOptions, invalidate]);

  // The shells, fittings and radiators were built while rendering, the furniture in the layout
  // effect above: by now the first scene has asked for every model and texture it needs.
  const builtRef = useRef(onBuilt);
  useEffect(() => {
    builtRef.current?.();
  }, []);

  const itemsById = useMemo(
    () => new Map(scene.items.map((item) => [item.id, item])),
    [scene.items]
  );

  return { materials, roomFilter, joinery, shell, itemsGroup, itemsById, electricalGroup, roomLights, radiatorGroup, equipmentGroup, decorGroup, showerGlassGroup, decorHandles, showerHandles };
}

export type SceneGroups = ReturnType<typeof useSceneGroups>;
