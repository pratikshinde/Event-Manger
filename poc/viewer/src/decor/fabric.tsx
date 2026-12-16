import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

// Draped cloth: what turns a flat coloured board into a curtain or a swag.

/** A plane bent by `shape`: u runs 0..1 across, v runs 0..1 downwards. */
function sheet(su: number, sv: number, shape: (u: number, v: number) => [number, number, number]) {
  const g = new THREE.PlaneGeometry(1, 1, su, sv);
  const p = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...shape(uv.getX(i), 1 - uv.getY(i)));
  g.computeVertexNormals();
  return g;
}

function Cloth({ geometry, color, position, rotationY = 0 }: { geometry: THREE.BufferGeometry; color: string; position: [number, number, number]; rotationY?: number }) {
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} position={position} rotation={[0, rotationY, 0]} castShadow receiveShadow>
      <meshPhysicalMaterial color={color} roughness={0.72} sheen={0.7} sheenRoughness={0.45} sheenColor="#ffffff" side={THREE.DoubleSide} />
    </mesh>
  );
}

interface CurtainProps {
  width: number;
  height: number;
  color: string;
  /** centre of the top edge */
  position: [number, number, number];
  rotationY?: number;
}

/** A pleated curtain hanging from its top edge, facing +Z. */
export function Curtain({ width, height, color, position, rotationY }: CurtainProps) {
  const geo = useMemo(() => {
    const folds = Math.max(2, Math.round(width / 0.3));
    return sheet(folds * 8, 8, (u, v) => {
      const a = u * folds * Math.PI * 2;
      // pleats are tight at the rail and open out towards the floor
      const depth = 0.028 + 0.055 * v;
      return [(u - 0.5) * width, -v * height, Math.sin(a) * depth + Math.sin(a * 0.37 + 1) * 0.025 * v];
    });
  }, [width, height]);
  return <Cloth geometry={geo} color={color} position={position} rotationY={rotationY} />;
}

/** Scalloped swags hanging between points along a beam, facing +Z. */
export function Swag({ width, drop, color, position, rotationY, spans = 2 }: Omit<CurtainProps, 'height'> & { drop: number; spans?: number }) {
  const geo = useMemo(
    () =>
      sheet(spans * 24, 14, (u, v) => {
        const sag = Math.sin((u * spans - Math.floor(u * spans * 0.9999)) * Math.PI);
        const y = -v * drop * (0.3 + 0.7 * sag);
        // the cloth bellies outwards in the middle of a swag, with soft horizontal ripples
        const z = sag * v * 0.09 + Math.sin(v * Math.PI * 5) * 0.022 * sag;
        return [(u - 0.5) * width, y, z];
      }),
    [width, drop, spans],
  );
  return <Cloth geometry={geo} color={color} position={position} rotationY={rotationY} />;
}
