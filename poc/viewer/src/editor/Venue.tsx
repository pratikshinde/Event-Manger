import { useEffect, useMemo } from 'react';
import { Grid, Sky } from '@react-three/drei';
import * as THREE from 'three';
import { isPreview, useEditor } from '../scene/store';
import { useScan } from '../scan/scanStore';
import { SpaceModel } from './SpaceModel';
import { rng } from '../decor/util';
import { Mass, type Pt } from '../decor/parts';
import { DOOR, HALL } from './shared';
import { floorTexture, grassTexture, pavingTexture, textTexture } from './textures';
import { CustomHall, DetailHall } from './CustomHall';
import { usePresent } from '../present/Present';
import { useUi } from '../ui';

const noRaycast = () => null;

// Placeholder venue: a plain hall with an entrance, portico, forecourt, path and gate.
// It stands in for the real drone scan; when a scan is loaded this whole thing is hidden.

function useTex<T extends THREE.Texture>(make: () => T): T {
  const t = useMemo(make, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => t.dispose(), [t]);
  return t;
}

function Trees() {
  const pts = useMemo(() => {
    const rand = rng('trees');
    const trunk: Pt[] = [];
    const crown: Pt[] = [];
    let tries = 0;
    while (trunk.length < 46 && tries++ < 600) {
      const x = -90 + rand() * 180;
      const z = -70 + rand() * 150;
      const nearBuilding = Math.abs(x) < 21 && z > -15 && z < 40;
      const nearPath = Math.abs(x) < 8 && z > 8;
      const insideGate = z > 61;
      // keep the sight lines of the Left / Right / Back side views clear
      const sideLine = Math.abs(x) > 19 && Math.abs(z) < 15;
      const backLine = z < -12 && z > -55 && Math.abs(x) < 15;
      if (nearBuilding || nearPath || insideGate || sideLine || backLine) continue;
      const s = 0.8 + rand() * 0.7;
      trunk.push({ x, y: 1.1 * s, z, r: 0.2 * s, sy: 5.4, ci: 0 });
      crown.push({ x, y: 3.4 * s, z, r: 1.7 * s, sy: 1.05, ci: Math.floor(rand() * 3) });
      crown.push({ x: x + (rand() - 0.5) * 0.5, y: 4.5 * s, z: z + (rand() - 0.5) * 0.5, r: 1.2 * s, ci: Math.floor(rand() * 3) });
    }
    return { trunk, crown };
  }, []);
  return (
    <group>
      <Mass pts={pts.trunk} colors={['#5a3f28']} rough={0.95} metal={0} low cast={false} />
      <Mass pts={pts.crown} colors={['#3f7a3a', '#4c8a3f', '#356b34']} rough={0.95} metal={0} low cast={false} />
    </group>
  );
}

function Windows() {
  const { w, d } = HALL;
  const spots: { p: [number, number, number]; ry: number }[] = [
    ...[-11, -6, 6, 11].map((x) => ({ p: [x, 2.9, d / 2] as [number, number, number], ry: 0 })),
    ...[-9, -3, 3, 9].map((x) => ({ p: [x, 2.9, -d / 2] as [number, number, number], ry: 0 })),
    ...[-6, 0, 6].flatMap((z) => [-w / 2, w / 2].map((x) => ({ p: [x, 2.9, z] as [number, number, number], ry: Math.PI / 2 }))),
  ];
  return (
    <group>
      {spots.map((s, i) => (
        <group key={i} position={s.p} rotation={[0, s.ry, 0]}>
          <mesh raycast={noRaycast}>
            <boxGeometry args={[2.5, 2.7, 0.32]} />
            <meshStandardMaterial color="#f4f0e8" roughness={0.7} />
          </mesh>
          <mesh raycast={noRaycast}>
            <boxGeometry args={[2.2, 2.4, 0.34]} />
            <meshStandardMaterial color="#9ec3e6" emissive="#7fa6cf" emissiveIntensity={0.35} roughness={0.08} metalness={0.5} transparent opacity={0.55} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Building({ ghost, roof }: { ghost: boolean; roof: boolean }) {
  const { w, d, h } = HALL;
  const t = 0.3;
  const floor = useTex(() => floorTexture([w / 2, d / 2]));
  const sign = useTex(() => textTexture('THE GRAND HALL', '#1d3a2c', '#f3e3b5', 1024, 160));
  const dw = DOOR.w;
  const sideW = (w - dw) / 2;
  const wallKey = ghost ? 'ghost' : 'solid';
  const wallProps = ghost
    ? ({ color: '#d7dbe2', transparent: true, opacity: 0.14, depthWrite: false } as const)
    : ({ color: '#ece5d8', roughness: 0.92 } as const);
  const wall = (key: string, p: [number, number, number], s: [number, number, number]) => (
    <mesh key={key} position={p} castShadow={!ghost} receiveShadow raycast={noRaycast}>
      <boxGeometry args={s} />
      <meshStandardMaterial key={wallKey} {...wallProps} />
    </mesh>
  );
  return (
    <group>
      {/* floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow raycast={noRaycast}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial map={floor} roughness={0.35} metalness={0.05} />
      </mesh>

      {/* walls: the front wall (z = +d/2) has the door gap */}
      {wall('b', [0, h / 2, -d / 2], [w + t, h, t])}
      {wall('l', [-w / 2, h / 2, 0], [t, h, d])}
      {wall('r', [w / 2, h / 2, 0], [t, h, d])}
      {wall('fl', [-(dw / 2 + (sideW + t / 2) / 2), h / 2, d / 2], [sideW + t / 2, h, t])}
      {wall('fr', [dw / 2 + (sideW + t / 2) / 2, h / 2, d / 2], [sideW + t / 2, h, t])}
      {wall('lintel', [0, DOOR.h + (h - DOOR.h) / 2, d / 2], [dw, h - DOOR.h, t])}
      {!ghost && <Windows />}

      {/* open double doors, swung back against the inside of the front wall */}
      {!ghost && [-1, 1].map((s) => (
        <mesh key={s} position={[s * (dw / 2 + 0.03), DOOR.h / 2, d / 2 - 0.62]} castShadow raycast={noRaycast}>
          <boxGeometry args={[0.06, DOOR.h - 0.05, 1.2]} />
          <meshStandardMaterial color="#4a3320" roughness={0.55} />
        </mesh>
      ))}

      {!ghost && (
        <>
          {/* entrance portico: canopy, two columns and the name board */}
          <mesh position={[0, 4.35, d / 2 + 1.7]} castShadow receiveShadow raycast={noRaycast}>
            <boxGeometry args={[7, 0.3, 3.4]} />
            <meshStandardMaterial color="#f1ece1" roughness={0.8} />
          </mesh>
          {[-2.6, 2.6].map((x) => (
            <mesh key={x} position={[x, 2.1, d / 2 + 1.8]} castShadow receiveShadow raycast={noRaycast}>
              <cylinderGeometry args={[0.25, 0.28, 4.2, 24]} />
              <meshStandardMaterial color="#f1ece1" roughness={0.7} />
            </mesh>
          ))}
          <mesh position={[0, 5.15, d / 2 + t / 2 + 0.01]} raycast={noRaycast}>
            <planeGeometry args={[8, 1.25]} />
            <meshStandardMaterial map={sign} roughness={0.6} />
          </mesh>
        </>
      )}

      {/* roof: only drawn when you are looking from eye level, so you can still see in while designing */}
      {roof && (
        <>
          <mesh position={[0, h + 0.18, 0]} raycast={noRaycast}>
            <boxGeometry args={[w + 0.8, 0.36, d + 0.8]} />
            <meshStandardMaterial color="#cfc8ba" roughness={0.9} />
          </mesh>
          {[-9, 0, 9].flatMap((x) =>
            [-5, 5].map((z) => (
              <mesh key={`${x},${z}`} position={[x, h - 0.03, z]} raycast={noRaycast}>
                <boxGeometry args={[1.6, 0.05, 0.6]} />
                <meshStandardMaterial color="#fff6e0" emissive="#ffe6b8" emissiveIntensity={1.6} />
              </mesh>
            )),
          )}
        </>
      )}
      {/* warm interior light, so the hall reads as an indoor room from a seat */}
      {[-8, 8].flatMap((x) => [-4, 4].map((z) => <pointLight key={`${x},${z}`} position={[x, h - 1.3, z]} intensity={roof ? 34 : 10} distance={24} decay={2} color="#ffe2b5" />))}
    </group>
  );
}

function Ground() {
  const grass = useTex(grassTexture);
  const court = useTex(() => pavingTexture([18, 12]));
  const path = useTex(() => pavingTexture([3, 14]));
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow raycast={noRaycast}>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial map={grass} roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 22]} receiveShadow raycast={noRaycast}>
        <planeGeometry args={[36, 24]} />
        <meshStandardMaterial map={court} roughness={0.85} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.025, 48]} receiveShadow raycast={noRaycast}>
        <planeGeometry args={[6, 28]} />
        <meshStandardMaterial map={path} roughness={0.85} />
      </mesh>
      {/* compound wall with a gate opening at x = 0 */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (4.5 + 20), 0.6, 62]} castShadow receiveShadow raycast={noRaycast}>
          <boxGeometry args={[40, 1.2, 0.3]} />
          <meshStandardMaterial color="#d9cfbd" roughness={0.9} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 4, 0, 62]}>
          <mesh position={[0, 1.4, 0]} castShadow receiveShadow raycast={noRaycast}>
            <boxGeometry args={[0.9, 2.8, 0.9]} />
            <meshStandardMaterial color="#d9cfbd" roughness={0.85} />
          </mesh>
          <mesh position={[0, 2.9, 0]} castShadow raycast={noRaycast}>
            <boxGeometry args={[1.1, 0.2, 1.1]} />
            <meshStandardMaterial color="#c4b8a0" roughness={0.85} />
          </mesh>
        </group>
      ))}
      <Trees />
    </group>
  );
}

export function Venue() {
  const mode = useEditor((s) => s.viewMode);
  const clearWalls = useEditor((s) => s.clearWalls);
  const evening = useUi((s) => s.light === 'evening');
  const showPerson = useEditor((s) => s.showPerson);
  const scanOn = useScan((s) => s.file !== null);
  const detail = useScan((s) => !!s.file && s.file.name.includes('.detail.'));
  const hall = useEditor((s) => s.hall);
  // with "Hide the placeholder building" unticked, a modelled venue is drawn around the scan: it fills what was not filmed
  const around = useScan((s) => !!s.file && !s.hideBuilding);
  const stop = usePresent((s) => (mode === 'present' ? s.stops[s.i] : undefined));
  const inside = stop ? !stop.open : isPreview(mode);
  const ghost = stop ? stop.open : !inside && clearWalls;
  const { w, d } = HALL;

  return (
    <group>
      {/* a hall of our own is indoors: no sky behind it */}
      {!evening && (hall && !hall.model && !scanOn ? <color attach="background" args={['#d9dce1']} /> : <Sky sunPosition={[40, 80, 33]} turbidity={5} rayleigh={1.1} mieCoefficient={0.004} />)}
      {scanOn && detail && hall && <DetailHall hall={hall} />}
      {around && hall?.model && <SpaceModel model={hall.model} inside={inside} ghost={ghost} plan={mode === 'plan'} />}
      {scanOn ? (
        // With a scan, only a shadow catcher stays so that decor still throws shadows on the real floor.
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow raycast={noRaycast}>
          <planeGeometry args={[300, 300]} />
          <shadowMaterial opacity={0.38} />
        </mesh>
      ) : (
        hall ? (
          <CustomHall hall={hall} ghost={ghost} inside={inside} plan={mode === 'plan' || !!stop?.drawing} showPerson={showPerson && mode !== 'present'} />
        ) : (
        <>
          <Ground />
          <Building ghost={ghost} roof={inside} />
          {!inside && !evening && (
            <>
              <Grid position={[0, 0.006, 0]} args={[w, d]} cellSize={1} cellThickness={0.6} cellColor="#8b8f99" sectionSize={5} sectionThickness={1.1} sectionColor="#d7dbe2" fadeDistance={120} raycast={noRaycast} />
              <Grid position={[0, 0.006, 22]} args={[36, 24]} cellSize={1} cellThickness={0.5} cellColor="#6e6a63" sectionSize={5} sectionThickness={1} sectionColor="#a39f96" fadeDistance={120} raycast={noRaycast} />
            </>
          )}
          {showPerson && mode !== 'present' && (
            <group position={[-2, 0, 5]}>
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
        </>
        )
      )}
    </group>
  );
}
