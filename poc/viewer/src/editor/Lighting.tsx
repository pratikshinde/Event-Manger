import { useCallback, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { useEditor } from '../scene/store';
import { useRecorder } from '../present/record';
import { frameRenderer, HALL } from './shared';

// How the venue is lit, and the two things that make objects look like they belong in it: a soft shadow wherever
// surfaces meet (ambient occlusion) and, in the evening, a glow around lamps and fairy lights.

/** Sun and sky by day; dim dusk plus warm stage lamps for the evening look. */
export function SceneLights({ evening }: { evening: boolean }) {
  const stage = useEditor((s) => s.items.find((i) => i.typeId.startsWith('stage')));
  const length = useEditor((s) => s.hall?.size.length ?? HALL.d);
  const [sx, sz] = stage?.pos ?? [0, -length / 2 + 3];
  // shadows cover the whole place: a long hall needs a wider (and finer) shadow picture than a room
  const reach = Math.max(36, Math.min(95, length * 0.55));
  const target = useMemo(() => new THREE.Object3D(), []);
  return (
    <>
      <hemisphereLight args={evening ? ['#5a6aa8', '#2b2118', 0.28] : ['#dfe9ff', '#6b6a5e', 0.35]} />
      <directionalLight
        position={[24, 48, 20]}
        intensity={evening ? 0.35 : 2.4}
        color={evening ? '#9db4ff' : '#fff3dd'}
        castShadow
        key={reach}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-near={1}
        shadow-camera-far={160}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      />
      {evening && (
        <>
          <primitive object={target} position={[sx, 1.2, sz]} />
          {[-1, 1].map((side) => (
            <spotLight key={side} target={target} position={[sx + side * 5, 6, sz + 6]} angle={0.62} penumbra={0.75} intensity={115} distance={28} decay={2} color={side < 0 ? '#ffd9a0' : '#ffc9a8'} />
          ))}
          <pointLight position={[sx, 3.2, sz + 1.5]} intensity={14} distance={10} decay={2} color="#ffb45e" />
          {[-6, 6].map((x) => (
            <pointLight key={x} position={[x, 3.4, sz + 11]} intensity={26} distance={20} decay={2} color="#ffcf8f" />
          ))}
        </>
      )}
    </>
  );
}

/** Ambient occlusion only for solid things: glass-like walls, grids, outlines and the invisible click floor stay out. */
class SolidGTAOPass extends GTAOPass {
  // soft shadows have no fine detail, so they are worked out at half size: a quarter of the pixels
  setSize(width: number, height: number) {
    super.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
  }

  _overrideVisibility() {
    const self = this as unknown as { scene: THREE.Scene; _visibilityCache: THREE.Object3D[] };
    self.scene.traverse((o) => {
      if (!o.visible) return;
      const any = o as unknown as { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isLine2?: boolean; isSprite?: boolean; material?: THREE.Material | THREE.Material[] };
      const m = Array.isArray(any.material) ? any.material[0] : any.material;
      if (any.isPoints || any.isLine || any.isLine2 || any.isSprite || (any.isMesh && m && (m.transparent || !m.depthWrite || !m.visible))) {
        o.visible = false;
        self._visibilityCache.push(o);
      }
    });
  }
}

/** Draws the frame through the effect passes instead of straight to the screen. */
export function Effects({ evening }: { evening: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const get = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const recording = useRecorder((s) => s.recording);

  const fx = useMemo(() => {
    const camera = get().camera;
    const composer = new EffectComposer(gl, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    const render = new RenderPass(scene, camera);
    const ao = new SolidGTAOPass(scene, camera);
    (ao as unknown as { normalMaterial: THREE.Material }).normalMaterial.side = THREE.DoubleSide;
    ao.updateGtaoMaterial({ radius: 0.4, distanceExponent: 1.4, thickness: 0.8, scale: 1.2, samples: 10 });
    ao.updatePdMaterial({ radius: 6, lumaPhi: 10, depthPhi: 2, normalPhi: 3 });
    ao.blendIntensity = 0.9;
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.18, 1.05);
    const output = new OutputPass();
    for (const pass of [render, ao, bloom, output]) composer.addPass(pass);
    return { composer, render, ao, bloom, output };
  }, [gl, scene, get]);

  useEffect(
    () => () => {
      fx.ao.dispose();
      fx.bloom.dispose();
      fx.output.dispose();
      fx.composer.dispose();
    },
    [fx],
  );
  useEffect(() => {
    fx.composer.setPixelRatio(dpr);
    fx.composer.setSize(size.width, size.height);
  }, [fx, size, dpr]);

  const draw = useCallback(() => {
    const camera = get().camera;
    fx.render.camera = camera;
    fx.ao.camera = camera;
    fx.composer.render();
  }, [fx, get]);

  fx.bloom.enabled = evening;
  useEffect(() => {
    frameRenderer.fn = draw;
    return () => {
      frameRenderer.fn = null;
    };
  }, [draw]);
  // while a video is being recorded the recorder asks for the frames itself
  useFrame(() => {
    if (!recording) draw();
  }, 1);
  return null;
}
