// Writes a SYNTHETIC "scan" of a banquet hall in the .splat format, to test the viewer's scan loading,
// orientation, scale and floor tools without needing a real drone capture.
//
// The hall is built at HALF real size (12 x 8 x 3 units), as if a scan came out at the wrong scale.
// Calibrate it by measuring the door (1.3 units wide here) and typing 2.6 m: the scale becomes 2.
//
// Format (32 bytes per splat): position 3 x float32, scale 3 x float32, colour 4 x uint8 (RGBA),
// rotation 4 x uint8 (quaternion w,x,y,z, each stored as q*128+128).
//
// Usage: node make-sample-splat.mjs [output-path]
import { writeFileSync } from 'node:fs';

const out = process.argv[2] ?? 'sample-venue.splat';
const W = 12, D = 8, H = 3; // units
const DOOR = 1.3;
const STEP = 0.07;

let seed = 12345;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

const splats = [];
const add = (x, y, z, rgb, size = STEP * 0.9) => {
  const j = (v) => Math.max(0, Math.min(255, Math.round(v + (rand() - 0.5) * 14)));
  splats.push({ x, y, z, size, r: j(rgb[0]), g: j(rgb[1]), b: j(rgb[2]) });
};

// floor: warm stone tiles in a checker pattern
for (let x = -W / 2; x <= W / 2; x += STEP)
  for (let z = -D / 2; z <= D / 2; z += STEP) {
    const tile = (Math.floor((x + 10) / 0.5) + Math.floor((z + 10) / 0.5)) % 2;
    add(x + (rand() - 0.5) * 0.02, 0, z + (rand() - 0.5) * 0.02, tile ? [196, 186, 168] : [178, 166, 146]);
  }

// walls: plaster, with a door gap in the +Z wall and tall windows
const inWindow = (u, y) => y > 1.0 && y < 2.4 && ((u > -5.2 && u < -4) || (u > -2.4 && u < -1.2) || (u > 1.2 && u < 2.4) || (u > 4 && u < 5.2));
for (let y = 0; y <= H; y += STEP) {
  for (let x = -W / 2; x <= W / 2; x += STEP) {
    add(x, y, -D / 2, inWindow(x, y) ? [150, 190, 230] : [232, 224, 210]); // back wall
    if (!(Math.abs(x) < DOOR / 2 && y < 2.7 / 2)) add(x, y, D / 2, inWindow(x, y) ? [150, 190, 230] : [232, 224, 210]); // front wall, door gap
  }
  for (let z = -D / 2; z <= D / 2; z += STEP) {
    add(-W / 2, y, z, y > 1 && y < 2.4 && Math.abs(z) < 2.5 ? [150, 190, 230] : [228, 220, 206]);
    add(W / 2, y, z, y > 1 && y < 2.4 && Math.abs(z) < 2.5 ? [150, 190, 230] : [228, 220, 206]);
  }
}

// two round pillars
for (const px of [-2.2, 2.2])
  for (let y = 0; y <= H; y += STEP * 0.8)
    for (let a = 0; a < Math.PI * 2; a += 0.28) add(px + Math.cos(a) * 0.25, y, -1 + Math.sin(a) * 0.25, [214, 206, 192], STEP * 0.8);

// a ceiling beam so the room reads as enclosed from inside
for (let x = -W / 2; x <= W / 2; x += STEP) for (let z = -0.1; z <= 0.1; z += STEP) add(x, H - 0.05, z, [120, 98, 72]);

const buf = Buffer.alloc(splats.length * 32);
const f = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
splats.forEach((s, i) => {
  const o = i * 32;
  f.setFloat32(o, s.x, true);
  f.setFloat32(o + 4, s.y, true);
  f.setFloat32(o + 8, s.z, true);
  f.setFloat32(o + 12, s.size, true);
  f.setFloat32(o + 16, s.size, true);
  f.setFloat32(o + 20, s.size, true);
  buf[o + 24] = s.r;
  buf[o + 25] = s.g;
  buf[o + 26] = s.b;
  buf[o + 27] = 255;
  buf[o + 28] = 255; // identity rotation: w = 1 -> 255, x,y,z = 0 -> 128
  buf[o + 29] = 128;
  buf[o + 30] = 128;
  buf[o + 31] = 128;
});
writeFileSync(out, buf);
console.log(`${splats.length.toLocaleString()} splats, ${(buf.length / 1e6).toFixed(2)} MB -> ${out}`);
