import type { ReactNode } from 'react';
import { WALL_T, onWall, planToWorld, wallFrame, type Fixture, type HallSpec, type ItemKind, type Opening, type WallName } from '../venue/hall';

// What makes a real space recognisable: stairs, built-in cabinets, shut doors, gates and grilles.

const noRaycast = () => null;

/** A box, in the local frame of its group. */
function Part({ p, s, c, r = 0.65, m = 0 }: { p: [number, number, number]; s: [number, number, number]; c: string; r?: number; m?: number }) {
  return (
    <mesh position={p} castShadow receiveShadow raycast={noRaycast}>
      <boxGeometry args={s} />
      <meshStandardMaterial color={c} roughness={r} metalness={m} />
    </mesh>
  );
}

/** Turns a group so that its local +Z points out of the hall through that wall. */
const FACING: Record<WallName, number> = { entrance: 0, right: Math.PI / 2, stage: Math.PI, left: -Math.PI / 2 };

function Stairs({ run, width, height }: { run: number; width: number; height: number }) {
  const steps = Math.max(3, Math.floor(run / 0.23));
  const tread = run / steps;
  const rise = Math.min(0.23, height / steps);
  return (
    <group>
      {Array.from({ length: steps }, (_, i) => {
        const z = -run / 2 + (i + 0.5) * tread;
        const h = (i + 1) * rise;
        return (
          <group key={i}>
            <Part p={[0, h / 2, z]} s={[width, h, tread]} c="#b9b5ae" r={0.55} />
            <Part p={[0, h + 0.012, z - 0.015]} s={[width + 0.02, 0.025, tread + 0.02]} c="#6f6d6a" r={0.3} />
            {[-1, 1].map((side) => (
              <Part key={side} p={[side * (width / 2 - 0.03), h + 0.45, z]} s={[0.025, 0.9, 0.025]} c="#e9e2cf" m={0.3} />
            ))}
          </group>
        );
      })}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * (width / 2 - 0.03), ((steps + 1) * rise) / 2 + 0.9, 0]} rotation={[-Math.atan2(rise, tread), 0, 0]}>
          <Part p={[0, 0, 0]} s={[0.05, 0.05, Math.hypot(run, (steps - 1) * rise)]} c="#2b2f36" m={0.5} r={0.35} />
        </group>
      ))}
    </group>
  );
}

function Cabinet({ length, depth, height }: { length: number; depth: number; height: number }) {
  const doors = Math.max(2, Math.round(length / 0.45));
  const each = length / doors;
  const legs = 0.14;
  return (
    <group>
      {[-1, 0, 1].map((i) => (
        <Part key={i} p={[(i * (length - 0.35)) / 2, legs / 2, 0]} s={[0.22, legs, depth - 0.08]} c="#8d8a85" />
      ))}
      <Part p={[0, legs + (height - legs) / 2, 0]} s={[length, height - legs, depth]} c="#d8c7a6" />
      <Part p={[0, height + 0.015, 0]} s={[length + 0.04, 0.03, depth + 0.04]} c="#bfa57c" />
      {Array.from({ length: doors }, (_, i) => {
        const x = -length / 2 + (i + 0.5) * each;
        return (
          <group key={i}>
            <Part p={[x, legs + (height - legs) / 2, -depth / 2 - 0.008]} s={[each - 0.07, height - legs - 0.12, 0.016]} c="#cdb893" />
            <Part p={[x + each * 0.28, legs + (height - legs) / 2, -depth / 2 - 0.03]} s={[0.025, 0.08, 0.025]} c="#8a6a35" m={0.7} r={0.3} />
          </group>
        );
      })}
    </group>
  );
}


const ITEM_COLOURS: Record<ItemKind, string> = {
  table: '#5a3a24', chair: '#4a2f1e', sofa: '#2f6b4a', armchair: '#2f6b4a', bed: '#d8d0c0', fireplace: '#a8573f', bookcase: '#6b3a22',
  piano: '#1e1e22', clock: '#5a3a24', painting: '#b08a4a', mirror: '#c9d4dc', chandelier: '#d6b25a', lamp: '#e8d9a8', rug: '#8a3a3a',
  curtain: '#8a6a45', plant: '#3d7a3d', tv: '#111214', desk: '#5a3a24', bench: '#5a3a24', stage: '#c9a24a', mandap: '#d8c27a', arch: '#e8b0b8', box: '#9a9488',
};

/** A piece of furniture or a feature of the room, drawn as simply as it can be and still be known for what it is.
 *  Local X runs along the wall behind it, local Z runs out from the wall: its back is at +Z, its front at -Z. */
function Item({ kind, length, run, height, colour, pitch, gap }: { kind: ItemKind; length: number; run: number; height: number; colour: string; pitch?: number; gap?: number }) {
  const L = length;
  const R = run;
  const H = height;
  const leg = (x: number, z: number, h: number, w = 0.05) => <Part key={`${x}${z}`} p={[x, h / 2, z]} s={[w, h, w]} c={colour} r={0.6} />;
  switch (kind) {
    case 'table':
    case 'desk': {
      const t = Math.min(0.06, H * 0.12);
      return (
        <group>
          <Part p={[0, H - t / 2, 0]} s={[L, t, R]} c={colour} r={0.35} />
          {[-1, 1].flatMap((a) => [-1, 1].map((b) => leg(a * (L / 2 - 0.1), b * (R / 2 - 0.1), H - t, 0.07)))}
        </group>
      );
    }
    case 'chair':
    case 'bench': {
      if (kind === 'chair' && (L > 0.9 || R > 0.9)) {
        // a block of chair rows: one chair every 0.55 m along, one row every 0.6 m, all facing out from the wall behind
        const nx = Math.max(1, Math.round(L / (gap ?? 0.55)));
        const nz = Math.max(1, Math.round(R / (pitch ?? 0.6)));
        const step = Math.max(1, Math.ceil(Math.sqrt((nx * nz) / 220)));
        const px = L / nx;
        const pz = R / nz;
        const cells: ReactNode[] = [];
        for (let i = 0; i < nx; i += step) {
          for (let j = 0; j < nz; j += step) {
            const cx = -L / 2 + (i + 0.5) * px;
            const cz = -R / 2 + (j + 0.5) * pz;
            cells.push(
              <group key={`${i}-${j}`}>
                <Part p={[cx, 0.42, cz]} s={[Math.min(0.45, px * step * 0.85), 0.84, Math.min(0.45, pz * step * 0.7)]} c={colour} r={0.9} />
                <Part p={[cx, 0.78, cz + 0.17]} s={[Math.min(0.45, px * step * 0.85), 0.34, 0.06]} c={colour} r={0.9} />
              </group>,
            );
          }
        }
        return <group>{cells}</group>;
      }
      const seat = Math.min(0.46, H * 0.55);
      return (
        <group>
          <Part p={[0, seat, 0]} s={[L, 0.05, R]} c={colour} r={0.5} />
          {kind === 'chair' && <Part p={[0, seat + (H - seat) / 2, R / 2 - 0.025]} s={[L, H - seat, 0.04]} c={colour} r={0.5} />}
          {[-1, 1].flatMap((a) => [-1, 1].map((b) => leg(a * (L / 2 - 0.04), b * (R / 2 - 0.04), seat, 0.04)))}
        </group>
      );
    }
    case 'sofa':
    case 'armchair':
      return (
        <group>
          <Part p={[0, 0.2, 0]} s={[L, 0.4, R]} c={colour} r={0.85} />
          <Part p={[0, 0.2 + (H - 0.2) / 2 + 0.1, R / 2 - 0.12]} s={[L, H - 0.2, 0.24]} c={colour} r={0.85} />
          {[-1, 1].map((a) => <Part key={a} p={[a * (L / 2 - 0.1), 0.38, 0]} s={[0.2, 0.52, R]} c={colour} r={0.85} />)}
        </group>
      );
    case 'bed':
      return (
        <group>
          <Part p={[0, 0.2, 0]} s={[L, 0.4, R]} c="#6b4a32" />
          <Part p={[0, 0.5, 0.02]} s={[L - 0.1, 0.2, R - 0.1]} c={colour} r={0.9} />
          <Part p={[0, 0.55, R / 2 - 0.03]} s={[L, Math.max(0.6, H - 0.2), 0.06]} c="#6b4a32" />
        </group>
      );
    case 'fireplace':
      return (
        <group>
          <Part p={[0, H / 2, 0]} s={[L, H, R]} c={colour} r={0.9} />
          <Part p={[0, Math.min(1.0, H * 0.4) / 2, -R / 2 - 0.005]} s={[L * 0.55, Math.min(1.0, H * 0.4), 0.02]} c="#1b1411" r={1} />
          <Part p={[0, Math.min(1.15, H * 0.5), -R / 2 - 0.05]} s={[L * 1.06, 0.07, R * 0.3]} c="#5a3a24" r={0.4} />
        </group>
      );
    case 'bookcase': {
      const shelves = Math.max(3, Math.round(H / 0.4));
      return (
        <group>
          <Part p={[0, H / 2, 0]} s={[L, H, R]} c={colour} />
          {Array.from({ length: shelves }, (_, i) => (
            <Part key={i} p={[0, ((i + 0.5) / shelves) * H, -R / 2 - 0.006]} s={[L - 0.1, H / shelves - 0.07, 0.01]} c="#2b1a10" />
          ))}
        </group>
      );
    }
    case 'piano':
      return (
        <group>
          <Part p={[0, 0.75, 0]} s={[L, 0.15, R]} c={colour} m={0.3} r={0.3} />
          <Part p={[0, 0.4, R * 0.2]} s={[L, 0.8, R * 0.6]} c={colour} m={0.3} r={0.3} />
          {[-1, 1].map((a) => <Part key={a} p={[a * (L / 2 - 0.05), 0.35, -R * 0.3]} s={[0.07, 0.7, 0.07]} c={colour} />)}
        </group>
      );
    case 'clock':
      return (
        <group>
          <Part p={[0, H / 2, 0]} s={[L, H, R]} c={colour} r={0.45} />
          <mesh position={[0, H * 0.8, -R / 2 - 0.01]} rotation={[Math.PI / 2, 0, 0]} raycast={noRaycast}>
            <cylinderGeometry args={[Math.min(L * 0.38, 0.14), Math.min(L * 0.38, 0.14), 0.02, 20]} />
            <meshStandardMaterial color="#efe6cf" />
          </mesh>
        </group>
      );
    case 'painting':
    case 'mirror':
      return (
        <group>
          <Part p={[0, H / 2, R / 2 - 0.02]} s={[L, H, 0.04]} c="#4a3420" r={0.4} />
          <Part p={[0, H / 2, R / 2 - 0.045]} s={[L - 0.1, H - 0.1, 0.01]} c={colour} r={kind === 'mirror' ? 0.1 : 0.7} m={kind === 'mirror' ? 0.6 : 0} />
        </group>
      );
    case 'chandelier':
      return (
        <group>
          <Part p={[0, H, 0]} s={[0.04, 0.5, 0.04]} c="#3a3226" />
          <mesh position={[0, H * 0.35, 0]} raycast={noRaycast}>
            <cylinderGeometry args={[Math.min(L, R) * 0.45, Math.min(L, R) * 0.3, H * 0.5, 14]} />
            <meshStandardMaterial color={colour} metalness={0.7} roughness={0.3} />
          </mesh>
        </group>
      );
    case 'lamp':
      return (
        <group>
          <Part p={[0, H * 0.4, 0]} s={[0.04, H * 0.8, 0.04]} c="#3a3226" />
          <mesh position={[0, H * 0.88, 0]} raycast={noRaycast}>
            <cylinderGeometry args={[Math.min(L, R) * 0.3, Math.min(L, R) * 0.5, H * 0.24, 14]} />
            <meshStandardMaterial color={colour} emissive={colour} emissiveIntensity={0.25} />
          </mesh>
        </group>
      );
    case 'rug':
      return <Part p={[0, 0.01, 0]} s={[L, 0.02, R]} c={colour} r={1} />;
    case 'curtain':
      return <Part p={[0, H / 2, R / 2 - 0.05]} s={[L, H, 0.1]} c={colour} r={1} />;
    case 'plant':
      return (
        <group>
          <Part p={[0, 0.15, 0]} s={[Math.min(L, 0.4), 0.3, Math.min(R, 0.4)]} c="#8a5a3a" />
          <mesh position={[0, 0.3 + (H - 0.3) / 2, 0]} raycast={noRaycast}>
            <sphereGeometry args={[Math.min(L, R) * 0.5, 14, 10]} />
            <meshStandardMaterial color={colour} roughness={1} />
          </mesh>
        </group>
      );
    case 'tv':
      return (
        <group>
          <Part p={[0, H / 2 + 0.1, R / 2 - 0.03]} s={[L, H - 0.2, 0.05]} c={colour} m={0.4} r={0.2} />
          <Part p={[0, 0.05, R / 2 - 0.1]} s={[L * 0.3, 0.1, 0.18]} c="#2a2a2e" />
        </group>
      );
    case 'stage':
      return (
        <group>
          <Part p={[0, Math.min(0.6, H * 0.3) / 2, 0]} s={[L, Math.min(0.6, H * 0.3), R]} c="#e9e6df" r={0.6} />
          <Part p={[0, Math.min(0.6, H * 0.3) + 0.01, 0]} s={[L - 0.1, 0.02, R - 0.1]} c={colour} r={0.5} />
          <Part p={[0, H / 2 + 0.2, R / 2 - 0.05]} s={[L, H - 0.4, 0.1]} c={colour} r={0.55} />
          <Part p={[0, H - 0.1, R / 2 - 0.12]} s={[L * 1.02, 0.2, 0.16]} c="#e8b0b8" r={0.9} />
        </group>
      );
    case 'mandap': {
      const top = Math.min(H, 3.2);
      return (
        <group>
          {[-1, 1].flatMap((a) => [-1, 1].map((b) => (
            <Part key={`${a}${b}`} p={[a * (L / 2 - 0.15), top / 2, b * (R / 2 - 0.15)]} s={[0.22, top, 0.22]} c="#f0e6d0" r={0.5} />
          )))}
          <Part p={[0, top + 0.05, 0]} s={[L, 0.12, R]} c={colour} r={0.6} />
          <Part p={[0, top - 0.08, 0]} s={[L + 0.05, 0.16, R + 0.05]} c="#e8b0b8" r={1} />
          <mesh position={[0, top + 0.45, 0]} rotation={[0, Math.PI / 4, 0]} raycast={noRaycast}>
            <coneGeometry args={[Math.max(L, R) * 0.62, 0.7, 4]} />
            <meshStandardMaterial color={colour} metalness={0.4} roughness={0.4} />
          </mesh>
        </group>
      );
    }
    case 'arch':
      return (
        <group>
          {[-1, 1].map((a) => <Part key={a} p={[a * (L / 2 - 0.05), (H - L / 2) / 2, 0]} s={[0.1, H - L / 2, 0.1]} c={colour} r={0.9} />)}
          <mesh position={[0, H - L / 2, 0]} raycast={noRaycast}>
            <torusGeometry args={[L / 2 - 0.05, 0.07, 8, 28, Math.PI]} />
            <meshStandardMaterial color={colour} roughness={0.9} />
          </mesh>
        </group>
      );
    default:
      return <Part p={[0, H / 2, 0]} s={[L, H, R]} c={colour} r={0.7} />;
  }
}

export function Fixtures({ hall }: { hall: HallSpec }) {
  return (
    <>
      {(hall.fixtures ?? []).map((f: Fixture, i) => {
        const [x, z] = planToWorld(hall, f.x + f.width / 2, f.y + f.depth / 2);
        // local Z runs towards the wall named, local X along it
        const across = f.wall === 'left' || f.wall === 'right';
        const [length, run] = across ? [f.depth, f.width] : [f.width, f.depth];
        return (
          <group key={i} position={[x, 0, z]} rotation={[0, FACING[f.wall], 0]}>
            {f.type === 'stairs' ? (
              <Stairs run={run} width={length} height={f.height} />
            ) : f.type === 'item' ? (
              <group position={[0, f.elev ?? 0, 0]}>
                <Item kind={f.kind ?? 'box'} length={length} run={run} height={f.height} colour={f.color ?? ITEM_COLOURS[f.kind ?? 'box']} pitch={f.pitch} gap={f.gap} />
              </group>
            ) : (
              <Cabinet length={length} depth={run} height={f.height} />
            )}
          </group>
        );
      })}
    </>
  );
}

/** A two-leaf shut door. */
function Shut({ width, height, colour }: { width: number; height: number; colour: string }) {
  return (
    <group>
      {[-1, 1].map((side) => (
        <group key={side} position={[(side * width) / 4, 0, 0]}>
          <Part p={[0, height / 2, 0]} s={[width / 2 - 0.02, height - 0.06, 0.07]} c={colour} r={0.45} />
          {[0.27, 0.72].map((y) => (
            <Part key={y} p={[0, height * y, -0.045]} s={[width / 2 - 0.2, height * 0.34, 0.02]} c={colour} r={0.35} />
          ))}
          <Part p={[-side * (width / 4 - 0.09), height * 0.5, -0.07]} s={[0.03, 0.14, 0.03]} c="#c7ccd1" m={0.85} r={0.25} />
        </group>
      ))}
    </group>
  );
}

/** A two-leaf steel gate with timber panels, standing open outwards. */
function Gate({ width, height, colour }: { width: number; height: number; colour: string }) {
  const leaf = width / 2;
  return (
    <group>
      {[-1, 1].map((side) => (
        <group key={side} position={[(side * width) / 2, 0, 0]} rotation={[0, side * 1.9, 0]}>
          <group position={[(-side * leaf) / 2, 0, 0]}>
            {[0.1, height * 0.3, height * 0.82, height - 0.04].map((y) => (
              <Part key={y} p={[0, y, 0]} s={[leaf, 0.07, 0.05]} c={colour} m={0.35} />
            ))}
            {[-leaf / 2 + 0.03, leaf / 2 - 0.03].map((x) => (
              <Part key={x} p={[x, height / 2, 0]} s={[0.06, height, 0.05]} c={colour} m={0.35} />
            ))}
            <Part p={[0, height * 0.56, 0]} s={[leaf * 0.62, height * 0.5, 0.03]} c="#8a4b2a" r={0.4} />
          </group>
        </group>
      ))}
    </group>
  );
}

function Bars({ width, height, colour }: { width: number; height: number; colour: string }) {
  const n = Math.max(2, Math.floor(width / 0.13));
  return (
    <group>
      {Array.from({ length: n + 1 }, (_, i) => (
        <Part key={i} p={[-width / 2 + (i * width) / n, height / 2, 0]} s={[0.028, height, 0.028]} c={colour} m={0.4} />
      ))}
      {[0.03, height / 2, height - 0.03].map((y) => (
        <Part key={y} p={[0, y, 0]} s={[width, 0.04, 0.035]} c={colour} m={0.4} />
      ))}
    </group>
  );
}

/** What stands in a door or window opening that has a style. */
export function OpeningFill({ hall, wall, opening }: { hall: HallSpec; wall: WallName; opening: Opening }): ReactNode {
  const [x, z] = onWall(hall, wall, opening.fromLeft + opening.width / 2, WALL_T / 3);
  const alongX = wallFrame(hall, wall).dir[0] !== 0;
  // local X along the wall, local -Z into the hall
  const turn = alongX ? (wall === 'entrance' ? 0 : Math.PI) : wall === 'right' ? Math.PI / 2 : -Math.PI / 2;
  const size = { width: opening.width, height: opening.height };
  return (
    <group position={[x, opening.sill, z]} rotation={[0, turn, 0]}>
      {opening.style === 'closed' && <Shut {...size} colour={opening.color ?? '#7a2531'} />}
      {opening.style === 'gate' && <Gate {...size} colour={opening.color ?? '#e6dfc9'} />}
      {opening.style === 'grille' && <Bars {...size} colour={opening.color ?? '#e6dfc9'} />}
    </group>
  );
}
