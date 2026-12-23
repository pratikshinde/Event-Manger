import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';

// Tiny building blocks shared by the decor types, so each type stays short and readable.

export type V3 = [number, number, number];

/** Gold drawn as polished metal, whatever each piece asked for: a brighter tone and a tight highlight. */
function surface(c: string, r: number, m: number) {
  const col = new THREE.Color(c);
  const hsl = col.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const gold = m >= 0.5 && hsl.h > 0.08 && hsl.h < 0.16 && hsl.s > 0.4 && hsl.l > 0.3 && hsl.l < 0.72;
  return gold ? { color: col.multiplyScalar(1.3), roughness: Math.min(r, 0.22), metalness: 1 } : { color: col, roughness: r, metalness: m };
}

interface BoxProps {
  p?: V3;
  s: V3;
  c: string;
  r?: number;
  m?: number;
  e?: string;
  ei?: number;
  cast?: boolean;
  rot?: V3;
  /** rounded corner radius, for cushions and upholstery */
  round?: number;
}
export function Box({ p = [0, 0, 0], s, c, r = 0.7, m = 0, e, ei = 1, cast = true, rot, round }: BoxProps) {
  if (round)
    return (
      <RoundedBox args={s} radius={round} smoothness={3} position={p} rotation={rot} castShadow={cast} receiveShadow>
        <meshStandardMaterial {...surface(c, r, m)} />
      </RoundedBox>
    );
  return (
    <mesh position={p} rotation={rot} castShadow={cast} receiveShadow>
      <boxGeometry args={s} />
      <meshStandardMaterial {...surface(c, r, m)} emissive={e ?? '#000000'} emissiveIntensity={e ? ei : 0} />
    </mesh>
  );
}

interface CylProps {
  p?: V3;
  r: number;
  /** top radius (defaults to r) */
  rt?: number;
  h: number;
  c: string;
  seg?: number;
  rough?: number;
  m?: number;
  e?: string;
  ei?: number;
  cast?: boolean;
  rot?: V3;
}
export function Cyl({ p = [0, 0, 0], r, rt, h, c, seg = 24, rough = 0.6, m = 0, e, ei = 1, cast = true, rot }: CylProps) {
  return (
    <mesh position={p} rotation={rot} castShadow={cast} receiveShadow>
      <cylinderGeometry args={[rt ?? r, r, h, seg]} />
      <meshStandardMaterial {...surface(c, rough, m)} emissive={e ?? '#000000'} emissiveIntensity={e ? ei : 0} />
    </mesh>
  );
}

export interface Pt {
  x: number;
  y: number;
  z: number;
  r: number;
  /** vertical stretch (balloons are slightly taller than wide) */
  sy?: number;
  /** which colour of the palette this one uses (defaults to its index) */
  ci?: number;
}

/**
 * Many small round things (balloons, flowers, bulbs) drawn as ONE instanced mesh.
 * That is what keeps a 400-balloon arch or a flower wall to a single draw call.
 */
export function Mass({
  pts,
  colors,
  rough = 0.3,
  metal = 0.05,
  low = false,
  cast = true,
  glow,
  unlit = false,
  opacity = 1,
  additive = false,
}: {
  pts: Pt[];
  colors: string[];
  rough?: number;
  metal?: number;
  /** low-poly spheres, for flowers and other things that come in thousands */
  low?: boolean;
  cast?: boolean;
  /** self-lit colour (bulbs, lanterns) */
  glow?: string;
  unlit?: boolean;
  opacity?: number;
  additive?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const colorKey = colors.join(',');
  useLayoutEffect(() => {
    const m = ref.current;
    const q = new THREE.Quaternion();
    const mx = new THREE.Matrix4();
    const pal = colorKey.split(',').map((c) => new THREE.Color(c));
    pts.forEach((p, i) => {
      mx.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.r, p.r * (p.sy ?? 1), p.r));
      m.setMatrixAt(i, mx);
      m.setColorAt(i, pal[(p.ci ?? i) % pal.length]);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [pts, colorKey]);

  return (
    <instancedMesh key={pts.length} ref={ref} args={[undefined, undefined, Math.max(1, pts.length)]} count={pts.length} castShadow={cast && !unlit}>
      {low ? <icosahedronGeometry args={[1, 1]} /> : <sphereGeometry args={[1, 16, 12]} />}
      {unlit ? (
        <meshBasicMaterial transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} blending={additive ? THREE.AdditiveBlending : THREE.NormalBlending} />
      ) : (
        <meshStandardMaterial roughness={rough} metalness={metal} emissive={glow ?? '#000000'} emissiveIntensity={glow ? 1.9 : 0} />
      )}
    </instancedMesh>
  );
}

/** Straight line segments (strings, ropes, wires) in one draw call. */
export function Lines({ pts, color }: { pts: number[]; color: string }) {
  return (
    <lineSegments key={pts.length}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[new Float32Array(pts), 3]} />
      </bufferGeometry>
      <lineBasicMaterial color={color} />
    </lineSegments>
  );
}

/** A hanging rope or string between two points, as segment pairs. */
export function sagLine(a: V3, b: V3, sag: number, steps = 14): number[] {
  const out: number[] = [];
  let prev = a;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const p: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    out.push(...prev, ...p);
    prev = p;
  }
  return out;
}
