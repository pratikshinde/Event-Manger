import type { ReactNode } from 'react';
import { WALL_T, onWall, planToWorld, wallFrame, type Fixture, type HallSpec, type Opening, type WallName } from '../venue/hall';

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
            {f.type === 'stairs' ? <Stairs run={run} width={length} height={f.height} /> : <Cabinet length={length} depth={run} height={f.height} />}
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
