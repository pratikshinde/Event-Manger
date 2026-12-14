import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera, PerspectiveCamera, TransformControls } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { isPreview, homePose, useEditor } from '../scene/store';
import { defaultParams, getDecor } from '../decor/registry';
import type { SceneItem } from '../scene/schema';
import { canWalk, clampToWorld, fpLive, gizmoState, objs, pathClear, probe, seatFromEvent, snapTo, venueFrame } from './shared';
import { CameraRig, FirstPerson, LiveCamera, TourRunner } from './CameraRigs';
import { Venue } from './Venue';
import { ViewBar } from './ViewBar';
// Spark (the splat renderer) is big, so it is only fetched once a scan is opened.
const ScanLayer = lazy(() => import('../scan/ScanLayer').then((m) => ({ default: m.ScanLayer })));
const ScanTools = lazy(() => import('../scan/ScanLayer').then((m) => ({ default: m.ScanTools })));
import { useScan } from '../scan/scanStore';

const noRaycast = () => null;

// ---------- one design item ----------

const ItemView = memo(function ItemView({ item, ghost = false }: { item: SceneItem; ghost?: boolean }) {
  const type = getDecor(item.typeId);
  const select = useEditor((s) => s.select);
  if (!type) return null;
  return (
    <group
      ref={(o) => {
        if (ghost) return;
        if (o) objs.set(item.id, o);
        else objs.delete(item.id);
      }}
      position={[item.pos[0], 0, item.pos[1]]}
      rotation={[0, item.rotY, 0]}
      raycast={ghost ? noRaycast : undefined}
      onClick={
        ghost
          ? undefined
          : (e) => {
              const st = useEditor.getState();
              if (st.viewMode === 'tour' || st.armedTypeId) return;
              // Walking, sitting, or "See from a spot" is on: a click puts you there (a chair seats you, anything else
              // stands you on the floor beside it). Dragging to look around is not a click.
              if (st.spotPick || st.viewMode === 'walk' || st.viewMode === 'seat') {
                if (e.delta >= 6) return;
                e.stopPropagation();
                const seat = seatFromEvent(e);
                if (seat) st.sitAt(seat.pos, seat.yaw);
                else st.goTo([e.point.x, e.point.z]);
                return;
              }
              e.stopPropagation();
              select(item.id);
            }
      }
      onDoubleClick={
        ghost
          ? undefined
          : (e) => {
              const st = useEditor.getState();
              if (isPreview(st.viewMode) || st.armedTypeId) return;
              const seat = seatFromEvent(e);
              if (seat) {
                e.stopPropagation();
                st.sitAt(seat.pos, seat.yaw);
              }
            }
      }
      onPointerMove={
        ghost
          ? undefined
          : (e) => {
              const st = useEditor.getState();
              if (!st.spotPick && st.viewMode !== 'walk' && st.viewMode !== 'seat') return;
              const seat = seatFromEvent(e);
              st.setHoverSeat(seat ? seat.pos : canWalk(e.point.x, e.point.z) ? [e.point.x, e.point.z] : null);
              e.stopPropagation();
            }
      }
      onPointerOut={ghost ? undefined : () => useEditor.getState().setHoverSeat(null)}
    >
      {type.render(item)}
    </group>
  );
});

/** Ring on the spot the pointer is over (a chair, or the floor), so it is clear where a click will put you. */
function SeatMarker() {
  const p = useEditor((s) => s.hoverSeat);
  if (!p) return null;
  return (
    <mesh position={[p[0], 0.03, p[1]]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={20} raycast={noRaycast}>
      <ringGeometry args={[0.32, 0.42, 36]} />
      <meshBasicMaterial color="#4da3ff" transparent opacity={0.95} depthTest={false} />
    </mesh>
  );
}

/** Where guests arrive: a green marker on the ground pointing into the venue. */
function EntranceMarker() {
  const e = useEditor((s) => s.entrance);
  return (
    <group position={[e.pos[0], 0.04, e.pos[1]]} rotation={[0, e.yaw, 0]} raycast={noRaycast}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <ringGeometry args={[0.5, 0.65, 32]} />
        <meshBasicMaterial color="#3ddc84" depthTest={false} transparent opacity={0.9} />
      </mesh>
      <mesh position={[0, 0.05, -0.95]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <coneGeometry args={[0.28, 0.6, 20]} />
        <meshBasicMaterial color="#3ddc84" depthTest={false} transparent opacity={0.9} />
      </mesh>
    </group>
  );
}

function SelectionBox({ id }: { id: string }) {
  const helper = useMemo(() => new THREE.Box3Helper(new THREE.Box3(), new THREE.Color('#4da3ff')), []);
  useFrame(() => {
    const o = objs.get(id);
    if (o) helper.box.setFromObject(o);
  });
  return <primitive object={helper} />;
}

// ---------- drag-and-drop support: find the floor point under the mouse ----------

function FloorProbe() {
  const { camera, gl } = useThree();
  useEffect(() => {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    probe.fn = (cx, cy) => {
      const r = gl.domElement.getBoundingClientRect();
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, camera);
      return rc.ray.intersectPlane(plane, hit) ? [hit.x, hit.z] : null;
    };
    return () => {
      probe.fn = null;
    };
  }, [camera, gl]);
  return null;
}

function Stats() {
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  const last = useRef(performance.now());
  useFrame(() => {
    if (++frames.current < 30) return;
    const now = performance.now();
    const fps = Math.round((frames.current * 1000) / (now - last.current));
    frames.current = 0;
    last.current = now;
    const el = document.getElementById('stats');
    if (el) el.textContent = `${fps} fps · ${gl.info.render.calls} draw calls · ${(gl.info.render.triangles / 1000).toFixed(0)}k triangles`;
  });
  return null;
}

/** Soft image-based lighting from a built-in room, so glossy balloons and metal pillars get real reflections. */
function Environ() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.5;
    return () => {
      scene.environment = null;
      env.dispose();
      pm.dispose();
    };
  }, [gl, scene]);
  return null;
}

// ---------- the 3D scene with tools ----------

type P2 = [number, number];

function itemFromDrag(typeId: string, a: P2, b: P2): { pos: P2; span: [number, number]; rotY: number } | null {
  const type = getDecor(typeId);
  if (!type) return null;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const dist = Math.hypot(dx, dz);
  const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (type.placement === 'line' && dist >= 0.3) return { pos: mid, span: [dist, 0], rotY: Math.atan2(-dz, dx) };
  if (type.placement === 'area' && Math.min(Math.abs(dx), Math.abs(dz)) >= 0.5)
    return { pos: mid, span: [Math.abs(dx), Math.abs(dz)], rotY: 0 };
  return null; // too small: treat as a click and use the default size
}

function Scene() {
  const items = useEditor((s) => s.items);
  const selectedId = useEditor((s) => s.selectedId);
  const armed = useEditor((s) => s.armedTypeId);
  const view = useEditor((s) => s.viewMode);
  const planFocus = useEditor((s) => s.planFocus);
  const gizmoMode = useEditor((s) => s.gizmo);
  const snap = useEditor((s) => s.snap);
  const spotPick = useEditor((s) => s.spotPick);
  const scanTool = useScan((s) => s.tool);
  const scanFile = useScan((s) => s.file);
  const preview = isPreview(view);
  // "See from a spot" is on, or you are already walking or seated: a click on the floor means "go there"
  const spot = spotPick || view === 'walk' || view === 'seat';

  const size = useThree((s) => s.size);
  const frame = venueFrame();
  // Plan view frames the hall plus a strip of the forecourt, or the whole approach when "Entrance & outside" is chosen.
  const plan =
    planFocus === 'hall'
      ? { cx: frame.cx, cz: frame.cz + 2, w: frame.w + 6, d: frame.d + 8 }
      : { cx: 0, cz: 30, w: 52, d: 76 };
  const planZoom = Math.max(2, Math.min(size.width / plan.w, size.height / plan.d));

  const [cursor, setCursor] = useState<P2 | null>(null);
  const [draft, setDraft] = useState<{ a: P2; b: P2 } | null>(null);
  // The ref is the source of truth for the drag (updated synchronously in the event handlers);
  // the state copy only exists to re-render the preview.
  const draftRef = useRef<{ a: P2; b: P2 } | null>(null);
  const armedRef = useRef(armed);
  armedRef.current = armed;

  const [target, setTarget] = useState<THREE.Object3D | null>(null);
  useEffect(() => {
    setTarget(selectedId ? (objs.get(selectedId) ?? null) : null);
  }, [selectedId, items]);

  // finish a drag even if the mouse is released outside the floor
  useEffect(() => {
    const up = () => {
      const d = draftRef.current;
      const typeId = armedRef.current;
      draftRef.current = null;
      setDraft(null);
      if (!d || !typeId) return;
      const st = useEditor.getState();
      const fit = itemFromDrag(typeId, d.a, d.b);
      if (fit) st.place(typeId, fit.pos, fit.span, fit.rotY);
      else st.place(typeId, d.a, undefined, 0);
    };
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  // preview of what will be placed
  const ghost = useMemo<SceneItem | null>(() => {
    if (!armed || !cursor) return null;
    const type = getDecor(armed);
    if (!type) return null;
    const base = { id: 'ghost', typeId: armed, params: defaultParams(type) };
    if (draft) {
      const fit = itemFromDrag(armed, draft.a, draft.b);
      if (fit) return { ...base, ...fit };
      return { ...base, pos: draft.a, rotY: 0, span: [...type.defaultSpan] };
    }
    return { ...base, pos: cursor, rotY: 0, span: [...type.defaultSpan] };
  }, [armed, cursor, draft]);

  // While a drawing tool or a scan tool is armed the left button draws/measures, so it must not also orbit or pan.
  const busy = !!armed || !!scanTool;
  const mouseButtons = {
    LEFT: busy ? null : view === 'plan' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.PAN,
  };
  const home = homePose();

  return (
    <>
      <Environ />
      <hemisphereLight args={['#dfe9ff', '#6b6a5e', 0.35]} />
      <directionalLight
        position={[24, 48, 20]}
        intensity={2.4}
        color="#fff3dd"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-36}
        shadow-camera-right={36}
        shadow-camera-top={36}
        shadow-camera-bottom={-36}
        shadow-camera-near={1}
        shadow-camera-far={160}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      />

      {view === 'plan' ? (
        <OrthographicCamera key="ortho" makeDefault position={[plan.cx, 80, plan.cz + 0.01]} up={[0, 0, -1]} zoom={planZoom} near={0.1} far={300} />
      ) : (
        <PerspectiveCamera key="persp" makeDefault position={home.pos} fov={50} near={0.1} far={600} />
      )}
      {(view === '3d' || view === 'plan') && (
        <OrbitControls
          key={`${view}-${planFocus}`}
          makeDefault
          enableRotate={view === '3d'}
          maxPolarAngle={Math.PI / 2.02}
          minDistance={1.5}
          maxDistance={220}
          target={view === 'plan' ? [plan.cx, 0, plan.cz] : home.target}
          mouseButtons={mouseButtons as never}
        />
      )}
      <CameraRig />
      <LiveCamera />
      {(view === 'walk' || view === 'seat') && <FirstPerson />}
      {view === 'tour' && <TourRunner />}

      <Venue />
      <Suspense fallback={null}>
        {scanFile && <ScanLayer />}
        {scanTool && <ScanTools />}
      </Suspense>

      {/* Invisible floor. While designing it receives the drawing clicks; while walking, or with "See from a spot"
          on, a click on it puts you at that spot. */}
      {view !== 'tour' && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, 0]}
          onPointerMove={(e) => {
            if (spot) {
              const { x, z } = e.point;
              const ok = canWalk(x, z) && (!preview || pathClear([fpLive.x, fpLive.z], [x, z]));
              useEditor.getState().setHoverSeat(ok ? [x, z] : null);
              return;
            }
            const p = clampToWorld([snapTo(e.point.x, snap), snapTo(e.point.z, snap)]);
            setCursor(p);
            if (draftRef.current) {
              const next = { a: draftRef.current.a, b: p };
              draftRef.current = next;
              setDraft(next);
            }
          }}
          onPointerDown={(e) => {
            if (!armed || e.button !== 0) return;
            e.stopPropagation();
            const p = clampToWorld([snapTo(e.point.x, snap), snapTo(e.point.z, snap)]);
            const type = getDecor(armed)!;
            if (type.placement === 'point') useEditor.getState().place(armed, p);
            else {
              const d = { a: p, b: p };
              draftRef.current = d;
              setDraft(d);
            }
          }}
          onPointerOut={() => {
            if (spot) useEditor.getState().setHoverSeat(null);
            else if (!draftRef.current) setCursor(null);
          }}
          onClick={(e) => {
            if (spot) {
              if (e.delta < 6) useEditor.getState().goTo([e.point.x, e.point.z]);
              return;
            }
            if (!armedRef.current && performance.now() > gizmoState.busyUntil) useEditor.getState().select(null);
          }}
        >
          <planeGeometry args={[400, 400]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}

      {items.map((it) => (
        <ItemView key={it.id} item={it} />
      ))}
      {ghost && !preview && <ItemView item={ghost} ghost />}
      <SeatMarker />
      {!preview && <EntranceMarker />}

      {selectedId && !armed && !preview && <SelectionBox id={selectedId} />}
      {target && !armed && !preview && !spotPick && (
        <TransformControls
          object={target}
          mode={gizmoMode}
          showX={gizmoMode === 'translate'}
          showY={gizmoMode === 'rotate'}
          showZ={gizmoMode === 'translate'}
          translationSnap={snap || null}
          rotationSnap={Math.PI / 12}
          size={0.8}
          onMouseDown={() => {
            gizmoState.busyUntil = Infinity;
          }}
          onMouseUp={() => {
            gizmoState.busyUntil = performance.now() + 200;
            if (!selectedId) return;
            target.position.y = 0;
            target.rotation.x = 0;
            target.rotation.z = 0;
            useEditor.getState().update(selectedId, { pos: [target.position.x, target.position.z], rotY: target.rotation.y });
          }}
        />
      )}

      <FloorProbe />
      <Stats />
    </>
  );
}

export function Viewport() {
  const armed = useEditor((s) => s.armedTypeId);
  const selected = useEditor((s) => s.selectedId);
  const snap = useEditor((s) => s.snap);
  const place = useEditor((s) => s.place);
  const view = useEditor((s) => s.viewMode);
  const spotPick = useEditor((s) => s.spotPick);
  const scanTool = useScan((s) => s.tool);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (isPreview(useEditor.getState().viewMode)) return;
    const id = e.dataTransfer.getData('text/decor');
    const p = probe.fn?.(e.clientX, e.clientY);
    if (id && p) place(id, clampToWorld([snapTo(p[0], snap), snapTo(p[1], snap)]));
  };

  const type = armed ? getDecor(armed) : null;
  const hint =
    view === 'walk'
      ? 'Click the floor to go there, or use W A S D / arrow keys. Drag to look around. Click a chair to sit.'
      : view === 'seat'
        ? 'Drag to look around. Click the floor or another chair to move.'
        : view === 'tour'
          ? 'Guided tour. Click anywhere or press Esc to stop.'
          : scanTool
            ? scanTool === 'measure'
              ? 'Click a point on the scan, then a second point a known distance away.'
              : scanTool === 'floor'
                ? 'Click a spot on the real floor.'
                : 'Click where guests arrive.'
            : spotPick
              ? 'Click any spot, a chair or the floor, to see the view from there. Esc to cancel.'
              : type
                ? type.placement === 'point'
                  ? `${type.name}: click in the scene to place. Esc to stop.`
                  : type.placement === 'line'
                    ? `${type.name}: drag a line. Esc to stop. Plan view is easiest for exact lines.`
                    : `${type.name}: drag a rectangle (aligned to the venue's axes). Esc to stop. Plan view is easiest.`
                : selected
                  ? 'Drag the arrows to move it. W move · E rotate · Delete removes.'
                  : 'Pick something on the left to add it. Press "See from a spot" to view the venue from anywhere.';

  return (
    <div className="viewport" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <Canvas shadows="percentage" dpr={[1, 2]} gl={{ antialias: true, powerPreference: 'high-performance' }}>
        <Scene />
      </Canvas>
      <div className="hint">{hint}</div>
      <div className="stats" id="stats" />
      <ViewBar />
    </div>
  );
}
