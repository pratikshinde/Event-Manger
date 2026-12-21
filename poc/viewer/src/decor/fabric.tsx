import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { rng } from './util';

// Draped cloth: what turns a flat coloured board into a curtain or a swag.

/** A plane bent by `shape`: u runs 0..1 across, v runs 0..1 downwards. `shade` darkens the inside of each fold,
 *  and the texture coordinates are in metres so the weave is the same size on every piece. */
function sheet(su: number, sv: number, metres: [number, number], shape: (u: number, v: number) => [number, number, number], shade: (u: number, v: number) => number) {
  const g = new THREE.PlaneGeometry(1, 1, su, sv);
  const p = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const col: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i);
    const v = 1 - uv.getY(i);
    p.setXYZ(i, ...shape(u, v));
    const c = shade(u, v);
    col.push(c, c, c);
    uv.setXY(i, u * metres[0], v * metres[1]);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

let weaveMap: THREE.DataTexture | null = null;
/** Threads crossing over and under, with the odd thicker one, as a bump picture 12 cm square. */
function weave() {
  if (weaveMap) return weaveMap;
  const n = 128;
  const rand = rng('weave');
  const thread = Array.from({ length: n }, () => (rand() - 0.5) * 0.5);
  const height = (x: number, y: number) => {
    const over = (Math.floor(x / 2) + Math.floor(y / 2)) % 2;
    return (over ? Math.sin((x * Math.PI) / 2) : Math.sin((y * Math.PI) / 2)) * 0.5 + thread[((x % n) + n) % n] + thread[((y % n) + n) % n] * 0.6;
  };
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const nx = (height(x - 1, y) - height(x + 1, y)) * 0.6;
      const ny = (height(x, y - 1) - height(x, y + 1)) * 0.6;
      const len = Math.hypot(nx, ny, 1);
      data.set([((nx / len) * 0.5 + 0.5) * 255, ((ny / len) * 0.5 + 0.5) * 255, ((1 / len) * 0.5 + 0.5) * 255, 255], (y * n + x) * 4);
    }
  weaveMap = new THREE.DataTexture(data, n, n);
  weaveMap.wrapS = weaveMap.wrapT = THREE.RepeatWrapping;
  weaveMap.repeat.set(8, 8);
  weaveMap.generateMipmaps = true;
  weaveMap.minFilter = THREE.LinearMipmapLinearFilter;
  weaveMap.magFilter = THREE.LinearFilter;
  weaveMap.anisotropy = 8;
  weaveMap.needsUpdate = true;
  return weaveMap;
}

/** Satin: the highlight that runs along a fold takes the colour of the cloth, only lighter. */
function Cloth({ geometry, color, position, rotationY = 0 }: { geometry: THREE.BufferGeometry; color: string; position: [number, number, number]; rotationY?: number }) {
  useEffect(() => () => geometry.dispose(), [geometry]);
  const sheen = useMemo(() => `#${new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45).getHexString()}`, [color]);
  return (
    <mesh geometry={geometry} position={position} rotation={[0, rotationY, 0]} castShadow receiveShadow>
      <meshPhysicalMaterial color={color} vertexColors roughness={0.5} sheen={0.8} sheenRoughness={0.3} sheenColor={sheen} normalMap={weave()} normalScale={[0.35, 0.35]} side={THREE.DoubleSide} />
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
    // no two pleats are quite alike
    const wave = (u: number, v: number) => u * folds * Math.PI * 2 + Math.sin(u * folds * 1.7 + v * 1.3) * 0.7 * v;
    return sheet(
      folds * 14,
      16,
      [width, height],
      (u, v) => {
        const a = wave(u, v);
        // pleats are tight at the rail and open out towards the floor
        const depth = 0.03 + 0.065 * v * (0.8 + 0.2 * Math.sin(u * 23));
        return [(u - 0.5) * width, -v * height, Math.sin(a) * depth + Math.sin(a * 0.37 + 1) * 0.03 * v + Math.sin(a * 2) * 0.008];
      },
      // light does not reach the back of a fold, and gathers least under the rail
      (u, v) => (0.55 + 0.45 * ((Math.sin(wave(u, v)) + 1) / 2) ** 0.8) * (v < 0.06 ? 0.75 + v * 4 : 1),
    );
  }, [width, height]);
  return <Cloth geometry={geo} color={color} position={position} rotationY={rotationY} />;
}

/** Scalloped swags hanging between points along a beam, facing +Z. */
export function Swag({ width, drop, color, position, rotationY, spans = 2 }: Omit<CurtainProps, 'height'> & { drop: number; spans?: number }) {
  const geo = useMemo(() => {
    const sagAt = (u: number) => Math.sin((u * spans - Math.floor(u * spans * 0.9999)) * Math.PI);
    return sheet(
      spans * 32,
      22,
      [width, drop],
      (u, v) => {
        const sag = sagAt(u);
        const y = -v * drop * (0.3 + 0.7 * sag);
        // the cloth bellies outwards in the middle of a swag, with soft horizontal ripples
        const z = sag * v * 0.09 + Math.sin(v * Math.PI * 5) * 0.028 * sag;
        return [(u - 0.5) * width, y, z];
      },
      (u, v) => 0.6 + 0.4 * ((Math.sin(v * Math.PI * 5) + 1) / 2) * sagAt(u) + 0.12 * (1 - sagAt(u)),
    );
  }, [width, drop, spans]);
  return <Cloth geometry={geo} color={color} position={position} rotationY={rotationY} />;
}
