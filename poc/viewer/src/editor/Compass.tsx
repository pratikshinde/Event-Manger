import { useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useEditor } from '../scene/store';
import { useScan } from '../scan/scanStore';
import { DIRECTIONS, capital, degreesOf, directionOf, hallBearing } from '../venue/compass';

// The compass in the corner: it turns as the view turns, and clicking it sets which way the hall really faces.

let dial: SVGGElement | null = null;
const right = new THREE.Vector3();

/** Lives inside the 3D canvas and turns the dial to match the camera. */
export function CompassDriver() {
  const camera = useThree((s) => s.camera);
  useFrame(() => {
    if (!dial) return;
    // the camera's right-hand direction stays level even when looking straight down, unlike its forward direction
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    const heading = hallBearing(useEditor.getState().hall) + (Math.atan2(right.x, -right.z) * 180) / Math.PI - 90;
    dial.setAttribute('transform', `rotate(${(-heading).toFixed(1)})`);
  });
  return null;
}

export function Compass() {
  const hall = useEditor((s) => s.hall);
  const setBearing = useEditor((s) => s.setBearing);
  const scan = useScan((s) => s.file !== null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  if (scan) return null; // a scan has no known direction yet
  const facing = directionOf(hallBearing(hall));
  return (
    <div className="compass" ref={box} onPointerDown={(e) => e.stopPropagation()} onBlur={(e) => !box.current?.contains(e.relatedTarget) && setOpen(false)}>
      <button className="compass-face" onClick={() => setOpen(!open)} aria-expanded={open} title="Compass. Click to set which way the hall faces.">
        <svg viewBox="-24 -24 48 48" width="48" height="48" aria-hidden="true">
          <g ref={(g) => void (dial = g)}>
            <path d="M0 -12 L4 0 L-4 0 Z" fill="#e5484d" />
            <path d="M0 12 L4 0 L-4 0 Z" fill="#aab1bd" />
            {(['N', 'E', 'S', 'W'] as const).map((letter, i) => (
              <text key={letter} transform={`rotate(${i * 90})`} y={-14} textAnchor="middle" fontSize="9" fontWeight="700" fill={letter === 'N' ? '#ff8085' : '#e8eaee'}>
                {letter}
              </text>
            ))}
          </g>
        </svg>
      </button>
      {open && (
        <div className="pop-panel right compass-panel">
          {hall ? (
            <>
              <span className="muted">Stand at the main door, looking into the hall. Which way are you facing?</span>
              <div className="pop-grid two">
                {DIRECTIONS.map((d) => (
                  <button key={d} className={d === facing ? 'on' : ''} onClick={() => (setBearing(degreesOf(d)), setOpen(false))}>
                    {capital(d)}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <span className="muted">Set up your hall first (the Hall button, or Plan an event). Then you can set its direction here.</span>
          )}
        </div>
      )}
    </div>
  );
}
