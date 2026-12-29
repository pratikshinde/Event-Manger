import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import type { Entrance } from '../scene/schema';
import { WALL_NAMES, WALL_T, mainDoorX, stageRect, wallFrame, wallLength, planToWorld, type HallSpec } from '../venue/hall';
import { clearOfModel } from '../venue/model';

// Small bridges between the React UI (outside the 3D canvas) and the 3D scene (inside it),
// plus the venue geometry that the camera, walking and placement all agree on.

/** Placeholder building, metres. Centred on the origin. A real scan replaces it. */
export const HALL = { w: 30, d: 20, h: 6 };

/** how the current frame is drawn when effect passes are on; the video recorder uses it too */
export const frameRenderer: { fn: null | (() => void) } = { fn: null };
/** The front (entrance) wall is at z = +d/2; the door is centred in it. */
export const DOOR = { w: 2.6, h: 2.7 };
/** Everything a manager may place: the building, the forecourt, the path and the gate. Grows with a large custom hall. */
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
export const venue: { scanBounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null; hall: HallSpec | null } = { scanBounds: null, hall: null };

/** Switch between the placeholder building (null) and a hall built from measurements. */
export function setVenueHall(hall: HallSpec | null) {
  venue.hall = hall;
  const w = hall ? hall.size.width : 0;
  const l = hall ? hall.size.length : 0;
  WORLD.minX = -Math.max(45, w / 2 + 15);
  WORLD.maxX = -WORLD.minX;
  WORLD.minZ = -Math.max(30, l / 2 + 15);
  WORLD.maxZ = Math.max(66, l / 2 + 25);
}

/** Height of the floor at a spot: the top of the hall's fixed stage, or the ground. */
export function floorY(x: number, z: number): number {
  if (venue.scanBounds || !venue.hall) return 0;
  const s = stageRect(venue.hall);
  return s && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ ? s.height : 0;
}

/** Footprint used to frame the side views: the scan when there is one, else the placeholder hall. */
export function venueFrame() {
  const b = venue.scanBounds;
  if (b) return { cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, w: b.maxX - b.minX, d: b.maxZ - b.minZ };
  if (venue.hall) return { cx: 0, cz: 0, w: venue.hall.size.width, d: venue.hall.size.length };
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
  if (venue.hall) return canWalkHall(venue.hall, x, z);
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

/** Walls stop you except where there is a door; pillars stop you. */
function canWalkHall(h: HallSpec, x: number, z: number): boolean {
  if (h.model) return clearOfModel(h.model, x, z, 0.22); // narrower: real gates and gaps are tight
  const DOOR_MARGIN = 0.2;
  for (const w of WALL_NAMES) {
    const f = wallFrame(h, w);
    const along = (x - f.origin[0]) * f.dir[0] + (z - f.origin[1]) * f.dir[1];
    const out = (x - f.origin[0]) * f.out[0] + (z - f.origin[1]) * f.out[1];
    if (out <= -PLAYER_R || out >= WALL_T + PLAYER_R) continue;
    if (along <= -WALL_T - PLAYER_R || along >= wallLength(h, w) + WALL_T + PLAYER_R) continue;
    const inDoor = h.walls[w].some((o) => o.type === 'door' && along > o.fromLeft + DOOR_MARGIN && along < o.fromLeft + o.width - DOOR_MARGIN);
    if (!inDoor) return false;
  }
  return !h.pillars.some((p) => {
    const [px, pz] = planToWorld(h, p.x, p.y);
    return Math.abs(x - px) < p.size / 2 + PLAYER_R && Math.abs(z - pz) < p.size / 2 + PLAYER_R;
  });
}

/** Where guests arrive for a custom hall: just outside the main door, or just inside the entrance wall. */
export function hallEntrance(h: HallSpec): Entrance {
  const x = mainDoorX(h);
  return x === null ? { pos: [0, h.size.length / 2 - 1], yaw: 0 } : { pos: [x, h.size.length / 2 + 3], yaw: 0 };
}

/** Where Walk in puts you. Behind a narrow gate (a house's own, filmed half open) it is hard to steer through from
 *  outside, so there you start just inside it. */
export function walkStart(e: Entrance): [number, number] {
  const h = venue.hall;
  if (!h?.model || venue.scanBounds || e.pos[1] <= h.size.length / 2) return e.pos;
  const doors = h.walls.entrance.filter((o) => o.type === 'door');
  const inside: [number, number] = [e.pos[0], h.size.length / 2 - 0.9];
  return doors.length && doors.every((o) => o.width < 1.5) && canWalk(...inside) ? inside : e.pos;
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
