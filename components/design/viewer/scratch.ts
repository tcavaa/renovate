import * as THREE from 'three';

// Scratch objects the picking and the drags share, so the per-move work allocates nothing.
export const dragFloorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
export const dragWallPlane = new THREE.Plane();
export const dragWallNormal = new THREE.Vector3();
export const dragWallPoint = new THREE.Vector3();
export const dragRaycaster = new THREE.Raycaster();
export const dragNdc = new THREE.Vector2();
export const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
export const dragHit = new THREE.Vector3();

/** Distance the pointer must travel before a press becomes a drag rather than a tap. */
export const DRAG_THRESHOLD_PX = 5;
