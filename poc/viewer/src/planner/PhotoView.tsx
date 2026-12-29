// The decoration on the real place: a picture from the video, with the design drawn over it from the same camera spot.
// Nothing of the room is redrawn. What stands in front (a pillar, a gate) hides the decoration behind it.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useEditor } from '../scene/store';
import { SceneLights } from '../editor/Lighting';
import { Environ, ItemView } from '../editor/Viewport';
import { hallKey, usePhotos, type Photo } from './photos';

/** further than this behind a real surface, the decoration is hidden: the depth is a guess, not a measurement */
const MARGIN = 0.35;

function Camera({ photo }: { photo: Photo }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    camera.fov = photo.fov;
    camera.position.set(...photo.pos);
    camera.up.set(...photo.up);
    camera.lookAt(...(photo.pos.map((v, i) => v + photo.forward[i]) as [number, number, number]));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    invalidate();
  }, [camera, invalidate, photo]);
  return null;
}

/** An unseen surface where the real things are: it writes only depth, so what is behind it is not drawn. */
function RealThings({ photo, aspect }: { photo: Photo; aspect: number }) {
  const [shape, setShape] = useState<THREE.BufferGeometry | null>(null);
  useEffect(() => {
    if (!photo.depth) return;
    let stale = false;
    const image = new Image();
    image.src = photo.depth;
    void image.decode().then(() => {
      if (stale) return;
      const { width: w, height: h } = image;
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width: w, height: h });
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(image, 0, 0);
      const grey = g.getImageData(0, 0, w, h).data;
      const forward = new THREE.Vector3(...photo.forward).normalize();
      const up = new THREE.Vector3(...photo.up).normalize();
      const right = new THREE.Vector3().crossVectors(forward, up).normalize();
      const tall = Math.tan((photo.fov * Math.PI) / 360);
      const points = new Float32Array(w * h * 3);
      const solid: boolean[] = [];
      const ray = new THREE.Vector3();
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const depth = (grey[(y * w + x) * 4] / 20) * (photo.scale ?? 1);
          ray.copy(forward)
            .addScaledVector(right, (((x + 0.5) / w) * 2 - 1) * tall * aspect)
            .addScaledVector(up, (1 - ((y + 0.5) / h) * 2) * tall);
          // the floor never hides anything: rugs and stages lie on it
          solid.push(depth > 0.2 && photo.pos[1] + ray.y * depth > 0.3);
          const far = depth + Math.max(MARGIN, depth * 0.08);
          points.set([photo.pos[0] + ray.x * far, photo.pos[1] + ray.y * far, photo.pos[2] + ray.z * far], (y * w + x) * 3);
        }
      }
      const faces: number[] = [];
      for (let y = 0; y < h - 1; y++) {
        for (let x = 0; x < w - 1; x++) {
          const a = y * w + x;
          const quad = [a, a + w, a + 1, a + 1, a + w, a + w + 1];
          for (const t of [quad.slice(0, 3), quad.slice(3)]) if (t.every((i) => solid[i])) faces.push(...t);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
      geometry.setIndex(faces);
      setShape(geometry);
    });
    return () => {
      stale = true;
      setShape(null);
    };
  }, [photo, aspect]);
  useEffect(() => () => shape?.dispose(), [shape]);
  if (!shape) return null;
  return (
    <mesh geometry={shape} renderOrder={-10}>
      <meshBasicMaterial colorWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function PhotoView() {
  const { photos, hall: taken } = usePhotos();
  const hall = useEditor((s) => s.hall);
  const items = useEditor((s) => s.items);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [behind, setBehind] = useState(true);
  const [aspect, setAspect] = useState(16 / 9);
  const box = useRef<HTMLDivElement>(null);
  const photo = photos[Math.min(at, photos.length - 1)];
  const backdrop = useMemo(() => photo?.image, [photo]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
      else if (e.key === 'ArrowRight') setAt((i) => (i + 1) % photos.length);
      else if (e.key === 'ArrowLeft') setAt((i) => (i + photos.length - 1) % photos.length);
      else return;
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, photos.length]);

  if (!photo || !hall || taken !== hallKey(hall) || !items.length) return null;
  if (!open) {
    return (
      <button className="real-photos-open" onClick={() => setOpen(true)}>
        See it on your real photos
      </button>
    );
  }

  /** the picture and the decoration as one image, for sending to the customer */
  const save = async () => {
    const drawn = box.current?.querySelector('canvas');
    if (!drawn) return;
    const image = new Image();
    image.src = photo.image;
    await image.decode();
    const out = document.createElement('canvas');
    Object.assign(out, { width: image.width, height: image.height });
    const g = out.getContext('2d')!;
    g.drawImage(image, 0, 0);
    g.drawImage(drawn, 0, 0, out.width, out.height);
    const link = document.createElement('a');
    link.download = `decorated-${at + 1}.jpg`;
    link.href = out.toDataURL('image/jpeg', 0.92);
    link.click();
  };

  return (
    <div className="real-photos" role="dialog" aria-label="Your real photos">
      <header>
        <button onClick={() => setAt((i) => (i + photos.length - 1) % photos.length)} aria-label="Previous photo">◀</button>
        <span>
          Photo {photos.indexOf(photo) + 1} of {photos.length}
        </span>
        <button onClick={() => setAt((i) => (i + 1) % photos.length)} aria-label="Next photo">▶</button>
        <label>
          <input type="checkbox" checked={behind} onChange={(e) => setBehind(e.target.checked)} /> Things in front hide the decoration
        </label>
        <button onClick={() => void save()}>Save picture</button>
        <button onClick={() => setOpen(false)}>Close</button>
      </header>
      <div className="frame">
        <div ref={box} style={{ aspectRatio: aspect, width: `min(100cqw, ${100 * aspect}cqh)` }}>
          <img src={backdrop} alt="Your place, from the video" onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
          <Canvas
            shadows="percentage"
            dpr={[1, 2]}
            camera={{ near: 0.1, far: 100 }}
            gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
            onCreated={({ gl }) => Object.assign(gl, { toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 0.88 })}
          >
            <Camera photo={photo} />
            <Environ />
            <SceneLights evening={false} />
            {behind && <RealThings photo={photo} aspect={aspect} />}
            {items.map((it) => (
              <ItemView key={it.id} item={it} ghost />
            ))}
            {/* only the shadows the decoration throws on the real floor */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]} receiveShadow>
              <planeGeometry args={[hall.size.width, hall.size.length]} />
              <shadowMaterial opacity={0.3} />
            </mesh>
          </Canvas>
        </div>
      </div>
    </div>
  );
}
