'use client';

/** What stands round the flat and lights it: the sky, the ground, the sun and the lamps. */

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { buildGround, skyTexture } from '@/lib/design3d/environment';
import type { NightLight } from '@/lib/design3d/buildStructure';
import type { Daylight } from '@/lib/design3d/daylight';
import type { PlanRoom } from '@/lib/design/types';
import { Headlamp } from '../WalkControls';

/** The sky behind everything (`lib/design3d/environment`), remade when the hour changes its colours. */
export function SkyBackground({ top, horizon }: { top: string; horizon: string }) {
  const texture = useMemo(() => skyTexture(top, horizon), [top, horizon]);
  useEffect(() => () => texture.dispose(), [texture]);
  return <primitive attach="background" object={texture} />;
}

/** The ground under the flat and the middle of the flat it is centred on. */
export function useGround(rooms: PlanRoom[]) {
  // The ground the flat stands on, centred under it (its grid is ruled in world coordinates,
  // so it lines up with the plan wherever the plane is). Scenery: nothing can pick it.
  const ground = useMemo(() => buildGround(), []);
  useEffect(
    () => () => {
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
    },
    [ground]
  );
  const groundCentre = useMemo(() => {
    const points = rooms.flatMap((room) => room.polygon);
    if (points.length === 0) return { x: 0, z: 0 };
    const xs = points.map((p) => p.x);
    const zs = points.map((p) => p.z);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
  }, [rooms]);
  return { ground, groundCentre };
}

/** The sun, the sky's light and the fills; `lamp` is the style's lamp colour. */
export function SceneLights({ daylight, lamp, walking }: { daylight: Daylight; lamp: string; walking: boolean }) {
  return (
    <>
      <hemisphereLight args={[daylight.skyColor, daylight.groundColor, daylight.hemisphereIntensity]} />
      <ambientLight intensity={daylight.ambientIntensity} color={daylight.skyColor} />
      <directionalLight
        castShadow
        position={daylight.sunPosition}
        intensity={daylight.sunIntensity}
        color={daylight.sunColor}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-24}
        shadow-camera-right={24}
        shadow-camera-top={24}
        shadow-camera-bottom={-24}
        shadow-camera-far={70}
        shadow-bias={-0.0005}
      />
      {/* A soft fill from the opposite side keeps interiors from going flat black by day. */}
      <directionalLight position={[-daylight.sunPosition[0], 9, -daylight.sunPosition[2]]} intensity={0.35 * (0.3 + 0.7 * daylight.daylight)} color={lamp} />
      {/*
        Standing inside, sunlight through the windows alone leaves the far side of a room
        black, so walk mode adds flat fill plus a soft light that travels with the viewer.
      */}
      {walking && (
        <>
          <ambientLight intensity={0.6 * (0.35 + 0.65 * daylight.daylight)} color={daylight.skyColor} />
          <Headlamp color={lamp} />
        </>
      )}
    </>
  );
}

/**
 * The lights that are switched on light the rooms from dusk — a light per room, keyed by the
 * room so a switch changes an intensity and not the number of lights (`nightLights`). By day
 * a lamp that is on only glows — its shade's lit material (`litModel`) — and is no light at
 * all: every point light is paid for on every lit pixel, for a glow the sun drowns anyway.
 * A lamp lent to a room because nothing is on dims with the evening; a fitting's light holds.
 */
export function RoomLights({ lights, daylight, lamp }: { lights: NightLight[]; daylight: Daylight; lamp: string }) {
  return (
    <>
      {daylight.interiorLightsOn &&
        lights.map((light) => (
          <pointLight
            key={light.id}
            position={light.position}
            intensity={light.intensity * (light.standIn ? daylight.interiorIntensity : Math.max(0.6, daylight.interiorIntensity))}
            distance={light.distance}
            decay={1.5}
            color={light.color ?? lamp}
          />
        ))}
    </>
  );
}
