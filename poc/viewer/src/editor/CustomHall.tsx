import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { Grid, Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { useEditor } from '../scene/store';
import { capital, hallBearing, wallDirection } from '../venue/compass';
import { WALL_NAMES, WALL_T, onWall, planToWorld, stageRect, wallFrame, wallLength, type HallSpec, type WallName, type WallPhoto } from '../venue/hall';
import { checkerTexture, floorTexture, } from './textures';
import { Fixtures, OpeningFill } from './Fixtures';
import { SpaceModel } from './SpaceModel';
import { useUi } from '../ui';

// The hall built from measurements: floor, walls with real door and window openings, pillars and the fixed stage.
// In the Plan view it also carries the dimensions, so the manager designs on a to-scale drawing.

const noRaycast = () => null;

function useTex<T extends THREE.Texture>(make: () => T, key: string): T {
  const t = useMemo(make, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => t.dispose(), [t]);
  return t;
}

/** A box standing on a wall, from `a` to `b` metres along it and from height `y0` to `y1`. */
function WallBox({ hall, wall, a, b, y0, y1, out = WALL_T / 2, thick = WALL_T, children }: { hall: HallSpec; wall: WallName; a: number; b: number; y0: number; y1: number; out?: number; thick?: number; children: ReactNode }) {
  if (b - a < 0.005 || y1 - y0 < 0.005) return null;
  const [x, z] = onWall(hall, wall, (a + b) / 2, out);
  const alongX = wallFrame(hall, wall).dir[0] !== 0;
  return (
    <mesh position={[x, (y0 + y1) / 2, z]} raycast={noRaycast} receiveShadow>
      <boxGeometry args={alongX ? [b - a, y1 - y0, thick] : [thick, y1 - y0, b - a]} />
      {children}
    </mesh>
  );
}

/** A wall with everything on it. Seen from its outer side it is left out, so the camera outside always sees in. */
function Cutaway({ hall, wall, active, children }: { hall: HallSpec; wall: WallName; active: boolean; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const { width: w, length: l } = hall.size;
  useFrame(({ camera }) => {
    if (!ref.current) return;
    const { x, z } = camera.position;
    const beyond = { stage: z < -l / 2, entrance: z > l / 2, left: x < -w / 2, right: x > w / 2 }[wall];
    ref.current.visible = !(active && beyond);
  });
  return <group ref={ref}>{children}</group>;
}

/** A picture cut from the video, on the inner face of its wall. */
function Photo({ hall, photo }: { hall: HallSpec; photo: WallPhoto }) {
  const map = useTex(() => {
    const t = new THREE.TextureLoader().load(photo.tex);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, photo.tex);
  const [x, z] = onWall(hall, photo.wall, photo.fromLeft + photo.width / 2, -0.02);
  const turn = { stage: 0, entrance: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }[photo.wall];
  return (
    <mesh position={[x, photo.sill + photo.height / 2, z]} rotation={[0, turn, 0]} raycast={noRaycast}>
      <planeGeometry args={[photo.width, photo.height]} />
      <meshBasicMaterial map={map} color="#e8e8e8" />
    </mesh>
  );
}

function Walls({ hall, inside, plan }: { hall: HallSpec; inside: boolean; plan: boolean }) {
  const H = hall.size.height;
  const solid = () =>
    plan ? (
      <meshBasicMaterial key="plan" color="#2b3445" />
    ) : (
      <meshStandardMaterial key="solid" color={hall.wallColor ?? '#ece5d8'} roughness={0.92} />
    );
  return (
    <group>
      {WALL_NAMES.map((w) => {
        const len = wallLength(hall, w);
        const parts: ReactNode[] = [];
        let at = -WALL_T; // run past the ends so the corners close
        // one picture over the whole wall: nothing is drawn in its doorways
        const covered = !plan && hall.photos?.some((p) => p.wall === w && p.fromLeft < 0.02 && p.sill < 0.02 && p.width > len - 0.02);
        hall.walls[w].forEach((o, i) => {
          const end = o.fromLeft + o.width;
          // where the video gave a picture of it, the picture is shown rather than a drawing
          const pictured = covered || !plan && hall.photos?.some((p) => p.wall === w && Math.abs(p.fromLeft - o.fromLeft) < 0.02 && Math.abs(p.sill - o.sill) < 0.02);
          const top = o.sill + o.height;
          parts.push(
            <WallBox key={`s${i}`} hall={hall} wall={w} a={at} b={o.fromLeft} y0={0} y1={H}>{solid()}</WallBox>,
            <WallBox key={`u${i}`} hall={hall} wall={w} a={o.fromLeft} b={end} y0={0} y1={o.sill}>{solid()}</WallBox>,
            <WallBox key={`o${i}`} hall={hall} wall={w} a={o.fromLeft} b={end} y0={top} y1={H}>{solid()}</WallBox>,
          );
          if (pictured) {
            at = end;
            return;
          }
          if (o.style && !plan) parts.push(<OpeningFill key={`f${i}`} hall={hall} wall={w} opening={o} />);
          if (o.style === 'grille' || o.style === 'gate') {
            // bars and gate leaves are the whole of it: no glass and no timber frame
          } else if (o.type === 'window') {
            parts.push(
              <WallBox key={`g${i}`} hall={hall} wall={w} a={o.fromLeft} b={end} y0={o.sill} y1={top} thick={0.04}>
                <meshStandardMaterial color="#9ec3e6" emissive="#7fa6cf" emissiveIntensity={0.35} roughness={0.1} metalness={0.4} transparent opacity={0.5} />
              </WallBox>,
            );
          } else {
            const frame = <meshStandardMaterial color="#4a3320" roughness={0.55} />;
            parts.push(
              <WallBox key={`l${i}`} hall={hall} wall={w} a={o.fromLeft} b={o.fromLeft + 0.08} y0={0} y1={top} thick={WALL_T + 0.04}>{frame}</WallBox>,
              <WallBox key={`r${i}`} hall={hall} wall={w} a={end - 0.08} b={end} y0={0} y1={top} thick={WALL_T + 0.04}>{frame}</WallBox>,
              <WallBox key={`h${i}`} hall={hall} wall={w} a={o.fromLeft} b={end} y0={top - 0.08} y1={top} thick={WALL_T + 0.04}>{frame}</WallBox>,
            );
          }
          at = end;
        });
        parts.push(<WallBox key="end" hall={hall} wall={w} a={at} b={len + WALL_T} y0={0} y1={H}>{solid()}</WallBox>);
        if (!plan) hall.photos?.filter((p) => p.wall === w).forEach((p, i) => parts.push(<Photo key={`ph${i}`} hall={hall} photo={p} />));
        return (
          <Cutaway key={w} hall={hall} wall={w} active={!inside && !plan}>
            {parts}
          </Cutaway>
        );
      })}
      {hall.services.map((s, i) => (
        <WallBox key={`p${i}`} hall={hall} wall={s.wall} a={s.fromLeft - 0.2} b={s.fromLeft + 0.2} y0={1.1} y1={1.5} out={-0.03} thick={0.08}>
          <meshStandardMaterial color="#f0b429" roughness={0.6} />
        </WallBox>
      ))}
    </group>
  );
}

function Interior({ hall, inside }: { hall: HallSpec; inside: boolean }) {
  const { width: w, length: l, height: h } = hall.size;
  const floor = useTex(() => (hall.floor === 'checker' ? checkerTexture([w / 0.6, l / 0.6]) : floorTexture([w / 2, l / 2])), `${w}x${l}${hall.floor ?? ''}`);
  const stage = stageRect(hall);
  const lamps = [-w / 4, w / 4].flatMap((x) => [-l / 4, l / 4].map((z) => [x, z] as const));
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow raycast={noRaycast}>
        <planeGeometry args={[w, l]} />
        {/* a floor colour seen in the video replaces the usual boards */}
        <meshStandardMaterial key={hall.floor ?? hall.floorColor ?? 'boards'} map={hall.floorColor && !hall.floor ? null : floor} color={hall.floorColor && !hall.floor ? hall.floorColor : '#ffffff'} roughness={0.35} metalness={0.05} />
      </mesh>
      {hall.pillars.map((p, i) => {
        const [x, z] = planToWorld(hall, p.x, p.y);
        return (
          <mesh key={i} position={[x, h / 2, z]} castShadow receiveShadow raycast={noRaycast}>
            <boxGeometry args={[p.size, h, p.size]} />
            <meshStandardMaterial color={hall.pillarColor ?? '#f1ece1'} roughness={0.75} />
          </mesh>
        );
      })}
      <Fixtures hall={hall} />
      {stage && (
        <mesh position={[(stage.minX + stage.maxX) / 2, stage.height / 2, (stage.minZ + stage.maxZ) / 2]} castShadow receiveShadow raycast={noRaycast}>
          <boxGeometry args={[stage.maxX - stage.minX, stage.height, stage.maxZ - stage.minZ]} />
          <meshStandardMaterial color="#9a6b45" roughness={0.6} />
        </mesh>
      )}
      {inside && (
        <>
          <mesh position={[0, h + 0.1, 0]} raycast={noRaycast}>
            <boxGeometry args={[w + 2 * WALL_T, 0.2, l + 2 * WALL_T]} />
            <meshStandardMaterial color="#e6e0d4" roughness={0.9} />
          </mesh>
          {lamps.map(([x, z]) => (
            <mesh key={`${x},${z}`} position={[x, h - 0.03, z]} raycast={noRaycast}>
              <boxGeometry args={[1.4, 0.05, 0.6]} />
              <meshStandardMaterial color="#fff6e0" emissive="#ffe6b8" emissiveIntensity={1.6} />
            </mesh>
          ))}
        </>
      )}
      {lamps.map(([x, z]) => (
        <pointLight key={`${x},${z}`} position={[x, Math.max(2, h - 1.2), z]} intensity={inside ? 15 * Math.min(1, Math.max(0.3, (h / 5) ** 2)) : 4} distance={Math.max(w, l)} decay={2} color="#ffe2b5" />
      ))}
    </group>
  );
}

/** Functions are held indoors: around the hall is a plain floor, not a garden. */
function Surround() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow raycast={noRaycast}>
      <planeGeometry args={[400, 400]} />
      <meshStandardMaterial color="#b9b4ac" roughness={1} />
    </mesh>
  );
}

// ---------- Plan view: dimensions and names ----------

const INK = '#0f2740';

function Label({ x, z, y, children, kind = '' }: { x: number; z: number; y: number; children: ReactNode; kind?: string }) {
  return (
    <Html position={[x, y, z]} center zIndexRange={[5, 0]} wrapperClass="dim-wrap">
      <span className={`dim ${kind}`}>{children}</span>
    </Html>
  );
}

const m = (v: number) => `${Math.round(v * 100) / 100} m`;

/** A dimension line with end ticks and its length in the middle. */
function Dimension({ a, b, y, text }: { a: [number, number]; b: [number, number]; y: number; text: string }) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const tx = (-(b[1] - a[1]) / len) * 0.3;
  const tz = ((b[0] - a[0]) / len) * 0.3;
  const tick = (p: [number, number]) => <Line points={[[p[0] - tx, y, p[1] - tz], [p[0] + tx, y, p[1] + tz]]} color="#ffd166" lineWidth={2} depthTest={false} renderOrder={10} raycast={noRaycast} />;
  return (
    <group>
      <Line points={[[a[0], y, a[1]], [b[0], y, b[1]]]} color="#ffd166" lineWidth={1.5} depthTest={false} renderOrder={10} raycast={noRaycast} />
      {tick(a)}
      {tick(b)}
      <Label x={(a[0] + b[0]) / 2} z={(a[1] + b[1]) / 2} y={y} kind="size">{text}</Label>
    </group>
  );
}

/** For the selected item: how far it is from the left wall and from the entrance wall. */
function ItemDistances({ hall, y }: { hall: HallSpec; y: number }) {
  const item = useEditor((s) => s.items.find((i) => i.id === s.selectedId));
  if (!item) return null;
  const [x, z] = item.pos;
  const w = hall.size.width / 2;
  const l = hall.size.length / 2;
  if (Math.abs(x) > w || Math.abs(z) > l) return null;
  return (
    <group>
      <Line points={[[-w, y, z], [x, y, z]]} color="#4da3ff" dashed dashSize={0.3} gapSize={0.2} depthTest={false} renderOrder={10} raycast={noRaycast} />
      <Line points={[[x, y, l], [x, y, z]]} color="#4da3ff" dashed dashSize={0.3} gapSize={0.2} depthTest={false} renderOrder={10} raycast={noRaycast} />
      <Label x={(x - w) / 2} z={z} y={y} kind="item">{m(x + w)}</Label>
      <Label x={x} z={(z + l) / 2} y={y} kind="item">{m(l - z)}</Label>
    </group>
  );
}

function PlanOverlay({ hall }: { hall: HallSpec }) {
  const { width: w, length: l, height: h } = hall.size;
  const y = h + 0.4;
  const stage = stageRect(hall);
  return (
    <group>
      <Dimension a={[-w / 2, -l / 2 - 1.8]} b={[w / 2, -l / 2 - 1.8]} y={y} text={m(w)} />
      <Dimension a={[-w / 2 - 1.8, -l / 2]} b={[-w / 2 - 1.8, l / 2]} y={y} text={m(l)} />
      {WALL_NAMES.flatMap((wall) =>
        hall.walls[wall].map((o, i) => {
          const a = onWall(hall, wall, o.fromLeft, WALL_T / 2);
          const b = onWall(hall, wall, o.fromLeft + o.width, WALL_T / 2);
          const at = onWall(hall, wall, o.fromLeft + o.width / 2, wall === 'left' || wall === 'right' ? -0.9 : -0.6);
          const colour = o.type === 'door' ? '#e5484d' : '#3b82f6';
          return (
            <group key={`${wall}${i}`}>
              <Line points={[[a[0], y, a[1]], [b[0], y, b[1]]]} color={colour} lineWidth={7} depthTest={false} renderOrder={10} raycast={noRaycast} />
              <Label x={at[0]} z={at[1]} y={y} kind={o.type}>{`${o.name} ${m(o.width)}`}</Label>
            </group>
          );
        }),
      )}
      {hall.pillars.map((p, i) => {
        const [x, z] = planToWorld(hall, p.x, p.y);
        return <Label key={i} x={x} z={z - p.size / 2 - 0.45} y={y}>{`P${i + 1} (${p.x}, ${p.y})`}</Label>;
      })}
      {stage && <Label x={(stage.minX + stage.maxX) / 2} z={(stage.minZ + stage.maxZ) / 2} y={y}>{`Fixed stage ${m(stage.maxX - stage.minX)} × ${m(stage.maxZ - stage.minZ)}, ${m(stage.height)} high`}</Label>}
      {([
        ['stage', 0, -l / 2 + 0.7],
        ['left', -w / 2 + 1.4, -l / 4],
        ['right', w / 2 - 1.4, -l / 4],
        ['entrance', 0, l / 2 + 1.1],
      ] as const).map(([wall, x, z]) => (
        <Label key={wall} x={x} z={z} y={y} kind="size">{`${capital(wallDirection(hallBearing(hall), wall))} wall${wall === 'entrance' ? ' · entrance' : ''}`}</Label>
      ))}
      <ItemDistances hall={hall} y={y} />
    </group>
  );
}

export function CustomHall({ hall, ghost, inside, plan, showPerson }: { hall: HallSpec; ghost: boolean; inside: boolean; plan: boolean; showPerson: boolean }) {
  const { width: w, length: l } = hall.size;
  const evening = useUi((s) => s.light === 'evening');
  return (
    <group>
      {hall.model ? (
        <SpaceModel model={hall.model} inside={inside} ghost={ghost} plan={plan} />
      ) : (
        <>
          <Surround />
          <Interior hall={hall} inside={inside} />
          <Walls hall={hall} inside={inside} plan={plan} />
        </>
      )}
      {!hall.model && !inside && !evening && <Grid position={[0, 0.006, 0]} args={[w, l]} cellSize={1} cellThickness={0.6} cellColor="#8b8f99" sectionSize={5} sectionThickness={1.1} sectionColor="#d7dbe2" fadeDistance={220} raycast={noRaycast} />}
      {plan && <PlanOverlay hall={hall} />}
      {showPerson && !plan && (
        <group position={[hall.model ? 0 : -2, 0, l / 4]}>
          <mesh position={[0, 0.8, 0]} castShadow raycast={noRaycast}>
            <capsuleGeometry args={[0.2, 1.1, 6, 12]} />
            <meshStandardMaterial color="#c7794c" roughness={0.8} />
          </mesh>
          <mesh position={[0, 1.58, 0]} castShadow raycast={noRaycast}>
            <sphereGeometry args={[0.13, 16, 12]} />
            <meshStandardMaterial color="#e2b79a" roughness={0.7} />
          </mesh>
        </group>
      )}
    </group>
  );
}


/** The measured hall seen together with its photo detail layer (a "*.detail.venue.splat"): the floor and every editable object
 *  are drawn here, while walls, drapes, ceiling and stage decor come from the photo layer. */
export function DetailHall({ hall }: { hall: HallSpec }) {
  const { width: w, length: l } = hall.size;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow raycast={noRaycast}>
        <planeGeometry args={[w, l]} />
        <meshStandardMaterial color={hall.floorColor ?? '#b9a58a'} roughness={0.6} />
      </mesh>
      {hall.pillars.map((p, i) => {
        const [x, z] = planToWorld(hall, p.x, p.y);
        return (
          <mesh key={i} position={[x, hall.size.height / 2, z]} castShadow receiveShadow raycast={noRaycast}>
            <boxGeometry args={[p.size, hall.size.height, p.size]} />
            <meshStandardMaterial color={hall.pillarColor ?? '#f1ece1'} roughness={0.75} />
          </mesh>
        );
      })}
      <Fixtures hall={hall} />
    </group>
  );
}
