import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EYE_STANDING, useEditor } from '../scene/store';
import type { SavedView } from '../scene/schema';
import { camLive, canWalk, floorY, fpLive } from './shared';

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const DEFAULT_FOV = 50;

/** A tall narrow screen (a phone held upright, a side panel) would show only a slice of the stage, so look wider there. */
const standingFov = (aspect: number) => (aspect < 1 ? Math.min(85, (Math.atan(Math.tan(Math.PI / 6) / aspect) * 360) / Math.PI) : DEFAULT_FOV);

type OrbitLike = { target: THREE.Vector3; update: () => void } | null;

/** Smoothly flies the design camera to a requested pose (side views, entrance, saved views). */
export function CameraRig() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as OrbitLike;
  const req = useEditor((s) => s.viewReq);
  const pending = useRef<typeof req>(null);
  const anim = useRef<{ fp: THREE.Vector3; ft: THREE.Vector3; tp: THREE.Vector3; tt: THREE.Vector3; t: number; dur: number } | null>(null);

  useEffect(() => {
    pending.current = req;
  }, [req]);

  useFrame((_, dt) => {
    if (pending.current && controls) {
      const r = pending.current;
      pending.current = null;
      anim.current = {
        fp: camera.position.clone(),
        ft: controls.target.clone(),
        tp: new THREE.Vector3(...r.pose.pos),
        tt: new THREE.Vector3(...r.pose.target),
        t: 0,
        dur: r.dur,
      };
    }
    const a = anim.current;
    if (!a || !controls) return;
    a.t = Math.min(1, a.t + dt / a.dur);
    const k = ease(a.t);
    camera.position.lerpVectors(a.fp, a.tp, k);
    controls.target.lerpVectors(a.ft, a.tt, k);
    controls.update();
    if (a.t >= 1) anim.current = null;
  });
  return null;
}

/** Keeps `camLive` current so "Save this view" can capture whatever the camera is looking at. */
export function LiveCamera() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as OrbitLike;
  const dir = useRef(new THREE.Vector3());
  const three = useThree();
  useEffect(() => {
    // Dev-only handle for testing from the browser console.
    if (import.meta.env.DEV) (window as unknown as { __three: unknown }).__three = three;
  }, [three]);
  useFrame(() => {
    camLive.pos = [camera.position.x, camera.position.y, camera.position.z];
    if (controls && useEditor.getState().viewMode === '3d') camLive.target = [controls.target.x, controls.target.y, controls.target.z];
    else {
      camera.getWorldDirection(dir.current);
      camLive.target = [camera.position.x + dir.current.x * 8, camera.position.y + dir.current.y * 8, camera.position.z + dir.current.z * 8];
    }
  });
  return null;
}

/**
 * Walk (WASD / arrows, drag to look) and seat view (fixed spot, drag to look, scroll to zoom).
 * Drag direction is "grab the world", like Street View, which is what customers on a phone expect.
 */
export function FirstPerson() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const fp = useEditor((s) => s.fp);
  const look = useRef({ yaw: 0, pitch: 0 });
  const keys = useRef(new Set<string>());

  useEffect(() => {
    camera.position.set(fp.pos[0], fp.pos[1], fp.pos[2]);
    look.current.yaw = fp.yaw;
    look.current.pitch = 0;
    camera.fov = standingFov(gl.domElement.clientWidth / gl.domElement.clientHeight);
    camera.updateProjectionMatrix();
    // `camera` matters: coming from the Plan view, the perspective camera only replaces the flat one a moment later.
  }, [fp.n, camera]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = gl.domElement;
    let id = -1;
    let lx = 0;
    let ly = 0;
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      id = e.pointerId;
      lx = e.clientX;
      ly = e.clientY;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      look.current.yaw += (e.clientX - lx) * 0.0045;
      look.current.pitch = clamp(look.current.pitch + (e.clientY - ly) * 0.0045, -1.35, 1.35);
      lx = e.clientX;
      ly = e.clientY;
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId === id) id = -1;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.fov = clamp(camera.fov + e.deltaY * 0.03, 28, 85);
      camera.updateProjectionMatrix();
    };
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      keys.current.add(e.key.toLowerCase());
    };
    const ku = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const blur = () => keys.current.clear();
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
      camera.fov = DEFAULT_FOV;
      camera.updateProjectionMatrix();
    };
  }, [gl, camera]);

  useFrame((_, dt) => {
    const l = look.current;
    const k = keys.current;
    const step = Math.min(dt, 0.05);
    if (k.has('arrowleft')) l.yaw += 1.6 * step;
    if (k.has('arrowright')) l.yaw -= 1.6 * step;
    if (!fp.locked) {
      const f = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
      const r = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0);
      if (f || r) {
        const speed = (k.has('shift') ? 4.5 : 2.2) * step;
        let dx = -Math.sin(l.yaw) * f + Math.cos(l.yaw) * r;
        let dz = -Math.cos(l.yaw) * f - Math.sin(l.yaw) * r;
        const len = Math.hypot(dx, dz) || 1;
        dx = (dx / len) * speed;
        dz = (dz / len) * speed;
        const p = camera.position;
        if (canWalk(p.x + dx, p.z)) p.x += dx; // moving one axis at a time lets you slide along walls
        if (canWalk(p.x, p.z + dz)) p.z += dz;
        p.y = EYE_STANDING + floorY(p.x, p.z); // step up onto and down from a fixed stage
      }
    }
    camera.rotation.set(l.pitch, l.yaw, 0, 'YXZ');
    fpLive.x = camera.position.x;
    fpLive.z = camera.position.z;
    fpLive.yaw = l.yaw;
  });
  return null;
}

/** The guided tour: flies through the saved views in order, then returns to design mode. */
export function TourRunner() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const run = useRef<{
    list: SavedView[];
    i: number;
    phase: 'move' | 'hold';
    t: number;
    dur: number;
    fp: THREE.Vector3;
    ft: THREE.Vector3;
    tp: THREE.Vector3;
    tt: THREE.Vector3;
  } | null>(null);
  const tgt = useRef(new THREE.Vector3());

  const label = (s: string) => {
    const el = document.getElementById('tour-label');
    if (el) el.textContent = s;
  };
  const leg = (list: SavedView[], i: number, fp: THREE.Vector3, ft: THREE.Vector3, first: boolean) => {
    const tp = new THREE.Vector3(...list[i].pos);
    const tt = new THREE.Vector3(...list[i].target);
    run.current = { list, i, phase: 'move', t: 0, dur: first ? 2.2 : clamp(fp.distanceTo(tp) / 4, 1.8, 6), fp: fp.clone(), ft: ft.clone(), tp, tt };
    label(`Tour ${i + 1} of ${list.length}: ${list[i].name}`);
  };

  useEffect(() => {
    const list = useEditor.getState().views;
    if (!list.length) {
      useEditor.getState().backToDesign();
      return;
    }
    camera.fov = DEFAULT_FOV;
    camera.updateProjectionMatrix();
    // Cut straight to the first view (a straight-line flight from wherever you were could pass through a wall),
    // then fly between the saved views, which the manager placed along a sensible path.
    const p = new THREE.Vector3(...list[0].pos);
    const t = new THREE.Vector3(...list[0].target);
    camera.position.copy(p);
    camera.lookAt(t);
    leg(list, 0, p, t, true);
    if (run.current) {
      run.current.phase = 'hold';
      run.current.dur = 1.6;
    }
    const stop = () => useEditor.getState().backToDesign();
    gl.domElement.addEventListener('pointerdown', stop);
    return () => {
      gl.domElement.removeEventListener('pointerdown', stop);
      run.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, dt) => {
    const r = run.current;
    if (!r) return;
    r.t += Math.min(dt, 0.25); // no collision to protect here, so a slow device still gets a tour of the right length
    if (r.phase === 'move') {
      const k = ease(Math.min(1, r.t / r.dur));
      camera.position.lerpVectors(r.fp, r.tp, k);
      tgt.current.lerpVectors(r.ft, r.tt, k);
      camera.lookAt(tgt.current);
      if (r.t >= r.dur) {
        r.phase = 'hold';
        r.t = 0;
        r.dur = 1.4;
      }
    } else if (r.t >= r.dur) {
      if (r.i + 1 >= r.list.length) {
        run.current = null;
        useEditor.getState().backToDesign();
      } else leg(r.list, r.i + 1, r.tp, r.tt, false);
    }
  });
  return null;
}
