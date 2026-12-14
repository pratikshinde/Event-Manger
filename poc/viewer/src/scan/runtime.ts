import * as THREE from 'three';
import type { SplatMesh } from '@sparkjsdev/spark';
import { venue } from '../editor/shared';
import { useScan } from './scanStore';

// The live scan objects and the maths on them. Kept apart from ScanLayer.tsx so the editor can load the
// (large) splat renderer only when a scan is actually opened.

export const scanRuntime: { group: THREE.Group | null; mesh: SplatMesh | null; localBox: THREE.Box3 | null } = {
  group: null,
  mesh: null,
  localBox: null,
};

const rad = (d: number) => (d * Math.PI) / 180;

function worldBox(): THREE.Box3 | null {
  const { group, mesh, localBox } = scanRuntime;
  if (!group || !mesh || !localBox) return null;
  group.updateMatrixWorld(true);
  return localBox.clone().applyMatrix4(mesh.matrixWorld);
}

export function applyTransform() {
  const g = scanRuntime.group;
  if (!g) return;
  const { scale, rot, offset } = useScan.getState();
  g.position.set(offset[0], offset[1], offset[2]);
  g.rotation.set(rad(rot[0]), rad(rot[1]), rad(rot[2]), 'YXZ');
  g.scale.setScalar(scale);
  const b = worldBox();
  venue.scanBounds = b ? { minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z } : null;
}

/** Put the scan's lowest point on the floor and its centre over the origin. */
export function dropToFloor() {
  const g = scanRuntime.group;
  if (!g) return;
  g.position.set(0, 0, 0);
  const b = worldBox();
  if (b) useScan.getState().set({ offset: [0, -b.min.y, 0] });
}
