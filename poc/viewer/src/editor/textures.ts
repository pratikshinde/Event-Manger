import * as THREE from 'three';
import { rng } from '../decor/util';

// Procedural textures drawn on a canvas, so the realistic ground, floor and signs need no downloads.

function make(size: number, repeat: [number, number], seed: string, draw: (g: CanvasRenderingContext2D, rand: () => number, n: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, rng(seed), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export const grassTexture = () =>
  make(256, [90, 90], 'grass', (g, r, n) => {
    g.fillStyle = '#5b8a3b';
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 4200; i++) {
      const l = 28 + r() * 22;
      g.fillStyle = `hsl(${88 + r() * 18} ${38 + r() * 18}% ${l}%)`;
      g.fillRect(r() * n, r() * n, 1 + r() * 2.5, 1 + r() * 4);
    }
  });

/** Stone slabs: one texture tile is 2 m x 2 m. */
export const pavingTexture = (repeat: [number, number]) =>
  make(512, repeat, 'paving', (g, r, n) => {
    const cells = 4;
    const s = n / cells;
    g.fillStyle = '#8f8b84';
    g.fillRect(0, 0, n, n);
    for (let y = 0; y < cells; y++)
      for (let x = 0; x < cells; x++) {
        const l = 60 + r() * 9;
        g.fillStyle = `hsl(${32 + r() * 8} ${6 + r() * 6}% ${l}%)`;
        g.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
        for (let k = 0; k < 40; k++) {
          g.fillStyle = `rgba(80,76,70,${r() * 0.08})`;
          g.fillRect(x * s + r() * s, y * s + r() * s, 1 + r() * 3, 1 + r() * 3);
        }
      }
  });

/** Polished stone floor: one texture tile is 2 m x 2 m, four 1 m tiles with grout lines and faint veins. */
export const floorTexture = (repeat: [number, number]) =>
  make(512, repeat, 'floor', (g, r, n) => {
    const s = n / 2;
    g.fillStyle = '#a79f90';
    g.fillRect(0, 0, n, n);
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        g.fillStyle = `hsl(${38 + r() * 6} ${12 + r() * 6}% ${80 + r() * 4}%)`;
        g.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
        g.strokeStyle = 'rgba(120,108,92,0.16)';
        for (let k = 0; k < 7; k++) {
          g.lineWidth = 0.5 + r() * 1.2;
          g.beginPath();
          const sx = x * s + r() * s;
          const sy = y * s + r() * s;
          g.moveTo(sx, sy);
          g.bezierCurveTo(sx + r() * 80 - 40, sy + r() * 80 - 40, sx + r() * 120 - 60, sy + r() * 120 - 60, sx + r() * 160 - 80, sy + r() * 160 - 80);
          g.stroke();
        }
      }
  });

/** Red and cream floor tiles, 0.3 m square: one texture tile is 0.6 m x 0.6 m. */
export const checkerTexture = (repeat: [number, number]) =>
  make(256, repeat, 'checker', (g, r, n) => {
    const s = n / 2;
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const red = (x + y) % 2 === 0;
        g.fillStyle = red ? '#a4574c' : '#e6dccd';
        g.fillRect(x * s, y * s, s, s);
        for (let k = 0; k < 260; k++) {
          g.fillStyle = red ? `rgba(70,25,20,${r() * 0.16})` : `rgba(130,112,90,${r() * 0.14})`;
          g.fillRect(x * s + r() * s, y * s + r() * s, 1 + r() * 3, 1 + r() * 3);
        }
        g.strokeStyle = 'rgba(90,75,60,0.45)';
        g.strokeRect(x * s + 0.5, y * s + 0.5, s - 1, s - 1);
      }
  });

/** Text on a coloured board (venue name, welcome signs). */
export function textTexture(text: string, bg: string, fg: string, w = 1024, h = 320, border = '#d8b25a') {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = border;
  g.lineWidth = 10;
  g.strokeRect(18, 18, w - 36, h - 36);
  g.lineWidth = 3;
  g.strokeRect(34, 34, w - 68, h - 68);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = h * 0.42;
  g.font = `italic 600 ${size}px Georgia, 'Times New Roman', serif`;
  while (g.measureText(text).width > w - 150 && size > 18) {
    size -= 4;
    g.font = `italic 600 ${size}px Georgia, 'Times New Roman', serif`;
  }
  g.fillText(text, w / 2, h / 2 + size * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** LED screen look: a colour gradient with a faint pixel grid. */
export function ledTexture(c1: string, c2: string) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = 'rgba(0,0,0,0.22)';
  g.lineWidth = 1;
  for (let x = 0; x < 512; x += 4) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 256);
    g.stroke();
  }
  for (let y = 0; y < 256; y += 4) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(512, y);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
