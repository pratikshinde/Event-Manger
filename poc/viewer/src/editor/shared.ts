import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import type { Entrance } from '../scene/schema';

// Small bridges between the React UI (outside the 3D canvas) and the 3D scene (inside it),
// plus the venue geometry that the camera, walking and placement all agree on.

/** Placeholder building, metres. Centred on the origin. A real scan replaces it. */
export const HALL = { w: 30, d: 20, h: 6 };
/** The front (entrance) wall is at z = +d/2; the door is centred in it. */
export const DOOR = { w: 2.6, h: 2.7 };
/** Everything a manager may place: the building, the forecourt, the path and the gate. */
export const WORLD = { minX: -45, maxX: 45, minZ: -30, maxZ: 66 };

export const DEFAULT_ENTRANCE: Entrance = { pos: [0, 34], yaw: 0 };

/** id -> the 3D object that draws that item (used by the gizmo and the selection box). */
export const objs = new Map<string, THREE.Object3D>();

/** Lets a drag-and-drop from the palette find the floor point under the mouse. */
export const probe: { fn: ((clientX: number, clientY: number) => [number, number] | null) | null } = { fn: null };

/** While the move/rotate gizmo is being dragged, clicks on the floor must not deselect. */
export const gizmoState = { busyUntil: 0 };

/** Live first-person camera, so "stand up" and "walk from here" continue from where you are. */
export const fpLive = { x: 0, z: 0, yaw: 0 };

/** Where the camera is and what it looks at right now, so "save this view" can capture it. */
export const camLive: { pos: [number, number, number]; target: [number, number, number] } = { pos: [0, 0, 0], target: [0, 0, 0] };

export const snapTo =(v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);

/** What the camera may walk on. With a scan loaded this becomes the scan's footprint (no walls known). */
export const venue: { scanBounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null } = { scanBounds: null };

/** Footprint used to frame the side views: the scan when there is one, else the placeholder hall. */
export function venueFrame() {
  const b = venue.scanBounds;
  if (b) return { cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, w: b.maxX - b.minX, d: b.maxZ - b.minZ };
  return { cx: 0, cz: 0, w: HALL.w, d: HALL.d };
}

export const clampToWorld = (p: [number, number]): [number, number] => [
  Math.max(WORLD.minX, Math.min(WORLD.maxX, p[0])),
  Math.max(WORLD.minZ, Math.min(WORLD.maxZ, p[1])),
];

const PLAYER_R = 0.3;
const WALL_HALF = 0.15 + PLAYER_R;

/** Collision for walking: false means "you cannot stand there". */
export function canWalk(x: number, z: number): boolean {
  const sb = venue.scanBounds;
  if (sb) return x > sb.minX - 25 && x < sb.maxX + 25 && z > sb.minZ - 25 && z < sb.maxZ + 25;
  if (x < WORLD.minX + 1 || x > WORLD.maxX - 1 || z < WORLD.minZ + 1 || z > WORLD.maxZ - 1) return false;
  const hw = HALL.w / 2;
  const hd = HALL.d / 2;
  const nearZ = (z0: number) => Math.abs(z - z0) < WALL_HALF && Math.abs(x) <= hw + WALL_HALF;
  const nearX = (x0: number) => Math.abs(x - x0) < WALL_HALF && Math.abs(z) <= hd + WALL_HALF;
  if (nearZ(-hd) || nearX(-hw) || nearX(hw)) return false;
  if (nearZ(hd) && Math.abs(x) > DOOR.w / 2 - PLAYER_R) return false; // front wall, with the door gap
  // the two columns holding up the entrance canopy
  for (const cx of [-2.6, 2.6]) if (Math.hypot(x - cx, z - (hd + 1.8)) < 0.25 + PLAYER_R) return false;
  return true;
}

/** True when you could walk in a straight line from one floor point to another without crossing a wall. */
export function pathClear(from: [number, number], to: [number, number]): boolean {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const steps = Math.max(1, Math.ceil(len / 0.2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (!canWalk(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t)) return false;
  }
  return true;
}

/** A chair the user clicked: where it is on the floor and which way it faces (same yaw convention as the camera). */
export interface SeatHit {
  pos: [number, number];
  yaw: number;
}

/** Chairs are drawn as instanced meshes tagged `userData.seat`; this turns a click into that chair's position. */
export function seatFromEvent(e: ThreeEvent<MouseEvent | PointerEvent>): SeatHit | null {
  const o = e.object as THREE.InstancedMesh;
  if (!o.userData?.seat || e.instanceId === undefined) return null;
  const m = new THREE.Matrix4();
  o.getMatrixAt(e.instanceId, m);
  m.premultiply(o.matrixWorld);
  const p = new THREE.Vector3().setFromMatrixPosition(m);
  const f = new THREE.Vector3(0, 0, 1).transformDirection(m); // a chair's front is its local +Z
  return { pos: [p.x, p.z], yaw: Math.atan2(-f.x, -f.z) };
}
