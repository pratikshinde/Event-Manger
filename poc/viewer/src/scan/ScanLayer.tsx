import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SparkRenderer, SplatMesh, type SplatFileType } from '@sparkjsdev/spark';
import { useEditor } from '../scene/store';
import { venue, venueFrame } from '../editor/shared';
import { useScan } from './scanStore';
import { applyTransform, dropToFloor, scanRuntime } from './runtime';

// Renders the real venue scan (a Gaussian splat) with Spark and handles the three calibration clicks:
// measure a known distance (scale), click the floor (height), click the entrance (where guests arrive).
//
// Structure:  group (offset, turn, scale)  ->  splat mesh (shifted so the group pivots on the scan's centre)

export function ScanLayer() {
  const { gl, scene } = useThree();
  const file = useScan((s) => s.file);
  const scale = useScan((s) => s.scale);
  const rot = useScan((s) => s.rot);
  const offset = useScan((s) => s.offset);

  useEffect(() => {
    if (!file) return;
    // Spark's defaults soften every splat (blurAmount 0.3) and draw its faint fringe out to sqrt(8) deviations. These
    // give a crisper picture that is also cheaper to draw on a laptop's built-in graphics.
    const spark = new SparkRenderer({ renderer: gl, blurAmount: 0, focalAdjustment: 2, maxStdDev: Math.sqrt(5) });
    scene.add(spark);
    if (import.meta.env.DEV) Object.assign(window, { __spark: spark });
    return () => {
      scene.remove(spark);
      spark.dispose();
    };
  }, [gl, scene, !!file]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const group = scanRuntime.group;
    if (!file || !group) return;
    let cancelled = false;
    const mesh = new SplatMesh({ fileBytes: file.bytes.slice(0), fileType: file.type as SplatFileType, fileName: file.name });
    mesh.initialized
      .then(() => {
        if (cancelled) return;
        const box = mesh.getBoundingBox(true);
        scanRuntime.localBox = box;
        // "*.venue.splat" comes out of pipeline/scripts/align_scan.py already upright, with the floor at y = 0, in
        // estimated metres and with the filming start point at the origin looking towards -Z. Keep it as it is:
        // re-centring or dropping the lowest stray splat to the floor would undo that.
        const aligned = file.name.toLowerCase().endsWith('.venue.splat');
        if (!aligned) mesh.position.copy(box.getCenter(new THREE.Vector3()).negate());
        group.add(mesh);
        scanRuntime.mesh = mesh;
        if (!aligned) dropToFloor();
        applyTransform();
        useScan.getState().setStatus('Ready', mesh.packedSplats?.numSplats ?? 0);
        // "Walk" starts where filming started, or else at the scan's near edge looking in.
        const f = venueFrame();
        useEditor.getState().setEntrance({ pos: aligned ? [0, 0] : [f.cx, f.cz + f.d / 2 + 6], yaw: 0 });
      })
      .catch((e: unknown) => {
        if (!cancelled) useScan.getState().setStatus(`Could not read this file: ${e instanceof Error ? e.message : String(e)}`);
      });
    return () => {
      cancelled = true;
      group.remove(mesh);
      mesh.dispose();
      scanRuntime.mesh = null;
      scanRuntime.localBox = null;
      venue.scanBounds = null;
    };
  }, [file?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    applyTransform();
  }, [scale, rot, offset]);

  return <group ref={(g) => void (scanRuntime.group = g)} />;
}

/** While a calibration tool is active, a click (not a drag) on the scan is measured against the splats themselves. */
export function ScanTools() {
  const { gl, camera } = useThree();
  const tool = useScan((s) => s.tool);
  const a = useScan((s) => s.measureA);
  const b = useScan((s) => s.measureB);

  useEffect(() => {
    if (!tool) return;
    const el = gl.domElement;
    const rc = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let down: [number, number] | null = null;
    const onDown = (e: PointerEvent) => {
      down = [e.clientX, e.clientY];
    };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, camera);
      const hit = scanRuntime.mesh ? rc.intersectObject(scanRuntime.mesh, false)[0]?.point : undefined;
      const ground = rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      const scan = useScan.getState();
      if (scan.tool === 'measure') {
        if (!hit) return; // a measurement needs a real surface point
        const p: [number, number, number] = [hit.x, hit.y, hit.z];
        if (!scan.measureA || scan.measureB) scan.setMeasure(p, null);
        else scan.setMeasure(scan.measureA, p);
      } else if (scan.tool === 'floor') {
        if (!hit) return;
        const o = scan.offset;
        scan.set({ offset: [o[0], o[1] - hit.y, o[2]] });
        scan.setTool(null);
      } else if (scan.tool === 'entrance') {
        const p = hit ?? ground;
        if (!p) return;
        const f = venueFrame();
        useEditor.getState().setEntrance({ pos: [p.x, p.z], yaw: Math.atan2(-(f.cx - p.x), -(f.cz - p.z)) });
        scan.setTool(null);
      }
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.style.cursor = 'crosshair';
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.style.cursor = '';
    };
  }, [tool, gl, camera]);

  const dot = (p: [number, number, number]) => (
    <mesh position={p} renderOrder={999}>
      <sphereGeometry args={[0.12, 16, 12]} />
      <meshBasicMaterial color="#ff3b6b" depthTest={false} />
    </mesh>
  );
  return (
    <group>
      {a && dot(a)}
      {b && dot(b)}
      {a && b && (
        <lineSegments renderOrder={999}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[new Float32Array([...a, ...b]), 3]} />
          </bufferGeometry>
          <lineBasicMaterial color="#ff3b6b" depthTest={false} />
        </lineSegments>
      )}
    </group>
  );
}
