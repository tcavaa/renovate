/**
 * Changes made to three.js objects that live on between renders. The scene, the camera and the
 * renderer are not React state: they are changed in place, from effects and frames, by functions
 * out here, so a hook reads as what it asks for and never seems to rewrite its own values.
 */

import * as THREE from 'three';

/** The camera's vertical angle of view, in degrees; an orthographic camera has none. */
export function setFieldOfView(camera: THREE.Camera, degrees: number): void {
  if (!(camera instanceof THREE.PerspectiveCamera)) return;
  camera.fov = degrees;
  camera.updateProjectionMatrix();
}

export function setExposure(renderer: THREE.WebGLRenderer, exposure: number): void {
  renderer.toneMappingExposure = exposure;
}

export function hide(object: THREE.Object3D): void {
  object.visible = false;
}
