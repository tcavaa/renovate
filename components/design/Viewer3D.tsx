'use client';

/**
 * The 3D studio viewport.
 *
 * The scene graph itself is built imperatively by `lib/design3d/buildScene` and mounted here
 * as `<primitive>`s, rather than being expressed as React components. That is on purpose: a
 * furnished flat is several hundred meshes, and rebuilding a React tree of that size on every
 * product swap would be far slower than reconciling a plain Three.js group.
 *
 * React's job here is the camera, the lights, and turning pointer input into selections and
 * drags.
 *
 * Two camera modes share the scene:
 *   - `orbit` — the doll's-house view, with walls facing the camera cut away
 *   - `walk`  — standing inside at eye height, walls and ceilings intact
 *
 * This file is the canvas and the public face (props and `ViewerApi`, from `viewer/types`); what
 * stands inside it is `viewer/SceneContent` and the hooks beside it.
 */

import { memo, Suspense, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { frameFor } from '@/lib/design3d/buildScene';
import { getStyle } from '@/lib/design/styles';
import { lightingForHour } from '@/lib/design3d/daylight';
import { FOG_FAR_M, FOG_NEAR_M } from '@/lib/design3d/environment';
import { cn } from '@/lib/utils';
import { ViewerGuard } from './ViewerGuard';
import { SceneLoading } from './SceneLoading';
import { SkyBackground } from './viewer/environment';
import { SceneContent } from './viewer/SceneContent';
import { useSceneLoading } from './viewer/useSceneLoading';
import type { Viewer3DProps } from './viewer/types';

export type { EditMode, Viewer3DProps, ViewerApi, ViewMode } from './viewer/types';

/**
 * Memoised: the studio re-renders for many things the view does not show (a tray, a dialogue,
 * the save status), and under demand rendering every re-render of the canvas's children drew a
 * frame. Its props are stable (the page's callbacks are `useCallback`s over stable actions).
 */
export const Viewer3D = memo(function Viewer3D(props: Viewer3DProps) {
  const style = getStyle(props.scene.styleId);
  const daylight = useMemo(() => lightingForHour(props.daylightHour ?? 13, style), [props.daylightHour, style]);
  // The camera is born where the framing will put it — the whole flat, or the room in focus —
  // so the view never opens for a beat at three.js's default spot, at floor level beside the
  // flat, before the framing catches up.
  const [initial] = useState(() => frameFor(props.plan, props.focusRoomId ?? null));
  const loading = useSceneLoading(props.sceneKey ?? 'flat');

  return (
    <div className={cn('relative', props.className)}>
      <ViewerGuard>
      <Canvas
        shadows
        // A frame is drawn when something changes, not sixty times a second while nothing does
        // (gotcha 24): R3F draws on a React change, drei's orbit on a camera move and its easing,
        // and `SceneContent` asks for one wherever it changes the scene itself — a file landing,
        // a drag, an outline, the keyboard pan. The walk-through moves the camera every frame.
        frameloop={props.viewMode === 'walk' ? 'always' : 'demand'}
        dpr={[1, 1.75]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        camera={{ fov: 48, near: 0.05, far: 200, position: initial.position }}
        onCreated={({ gl, camera, invalidate }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = daylight.exposure;
          gl.shadowMap.autoUpdate = false;
          gl.shadowMap.needsUpdate = true;
          camera.lookAt(...initial.target);
          // three takes the context back after the GPU dropped it (a driver reset, a tab long in
          // the background), but frames are drawn on demand: nothing asked for one, and the view
          // stayed black until the next touch.
          gl.domElement.addEventListener('webglcontextrestored', () => {
            gl.shadowMap.needsUpdate = true;
            invalidate();
          });
        }}
        onPointerMissed={() => {
          props.onSelectItem?.(null);
          props.onSelectSurface?.(null);
        }}
      >
        {/* The flat stands on a ruled ground under the hour's sky; the fog is the horizon's haze. */}
        <SkyBackground top={daylight.skyTop} horizon={daylight.skyHorizon} />
        <fog attach="fog" args={[daylight.background, FOG_NEAR_M, FOG_FAR_M]} />
        <Suspense fallback={null}>
          <SceneContent {...props} daylight={daylight} onBuilt={loading.built} />
        </Suspense>
      </Canvas>
      {loading.phase !== 'ready' && <SceneLoading done={loading.done} total={loading.total} leaving={loading.phase === 'leaving'} />}
      </ViewerGuard>
    </div>
  );
});
