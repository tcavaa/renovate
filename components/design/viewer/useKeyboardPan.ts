'use client';

import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { SceneView } from './types';

// Physical keys, so W is W on a Georgian layout too (it types წ there).
const PAN_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
/** Metres per second the view slides at; shift doubles it. */
const PAN_SPEED = 3.2;

// Scratch objects, so the per-frame work allocates nothing.
const tempVector = new THREE.Vector3();
const tempVector2 = new THREE.Vector3();
const tempVector3 = new THREE.Vector3();

/**
 * WASD and the arrows slide the view across the flat. The camera and its orbit target move
 * together along the camera's own forward and right, projected onto the floor, so "W"
 * always means "up the screen" whichever way the view has been turned.
 */
export function useKeyboardPan({ camera, orbitRef, invalidate }: Pick<SceneView, 'camera' | 'orbitRef' | 'invalidate'>, walking: boolean): void {
  const panKeys = useRef(new Set<string>());
  useEffect(() => {
    if (walking) return;
    const pressed = panKeys.current;
    // The mouse: drag turns the view (either button), the wheel zooms, the middle button
    // pans. While Space is held a drag pans instead, while Shift is held it moves through
    // the space (dolly) — the scheme the studio's help card describes.
    const setButtons = (left: number) => {
      const orbit = orbitRef.current;
      if (orbit) orbit.mouseButtons = { LEFT: left, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    };
    setButtons(THREE.MOUSE.ROTATE);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable)) return;
      if (event.code === 'Space') {
        setButtons(THREE.MOUSE.PAN);
        event.preventDefault();
        return;
      }
      if (event.key === 'Shift') {
        setButtons(THREE.MOUSE.DOLLY);
        return;
      }
      if (!PAN_KEYS.has(event.code)) return;
      pressed.add(event.code);
      event.preventDefault();
      // The slide runs in the frame loop below, which asks for the next frame while a key is held.
      invalidate();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.key === 'Shift') setButtons(THREE.MOUSE.ROTATE);
      pressed.delete(event.code);
    };
    const onBlur = () => {
      pressed.clear();
      setButtons(THREE.MOUSE.ROTATE);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      pressed.clear();
    };
  }, [walking, invalidate, orbitRef]);

  useFrame((_, delta) => {
    if (walking) return;
    const pressed = panKeys.current;
    if (pressed.size === 0) return;
    const forward = (pressed.has('KeyW') || pressed.has('ArrowUp') ? 1 : 0) - (pressed.has('KeyS') || pressed.has('ArrowDown') ? 1 : 0);
    const right = (pressed.has('KeyD') || pressed.has('ArrowRight') ? 1 : 0) - (pressed.has('KeyA') || pressed.has('ArrowLeft') ? 1 : 0);
    if (forward === 0 && right === 0) return;
    const fast = pressed.has('ShiftLeft') || pressed.has('ShiftRight');
    const step = PAN_SPEED * (fast ? 2 : 1) * Math.min(delta, 0.05);
    // Camera forward on the floor plane; right is perpendicular to it.
    camera.getWorldDirection(tempVector);
    tempVector.y = 0;
    if (tempVector.lengthSq() < 1e-6) tempVector.set(0, 0, -1);
    tempVector.normalize();
    tempVector2.set(-tempVector.z, 0, tempVector.x);
    tempVector3.set(0, 0, 0).addScaledVector(tempVector, forward * step).addScaledVector(tempVector2, right * step);
    camera.position.add(tempVector3);
    const orbit = orbitRef.current;
    if (orbit) {
      orbit.target.add(tempVector3);
      orbit.update();
    }
    invalidate();
  });
}
