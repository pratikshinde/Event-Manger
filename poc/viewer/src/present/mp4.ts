// Puts H.264 frames from the browser's VideoEncoder into an MP4 file: one video track, frames in the order shown.

type Part = Uint8Array | number[];

const u32 = (...v: number[]) => v.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const u16 = (...v: number[]) => v.flatMap((n) => [(n >>> 8) & 255, n & 255]);
const chars = (s: string) => [...s].map((c) => c.charCodeAt(0));
const zeros = (n: number) => new Array<number>(n).fill(0);

function box(type: string, ...parts: Part[]): Uint8Array {
  const size = 8 + parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(size);
  out.set([...u32(size), ...chars(type)]);
  let at = 8;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** `avcC` is the decoder description the encoder gives with its first frame; `keys` numbers the key frames from 1. */
export function mp4(frames: Uint8Array<ArrayBuffer>[], keys: number[], avcC: Uint8Array, width: number, height: number, fps: number): Blob {
  const n = frames.length;
  const rate = fps * 1000; // time units per second: each frame lasts 1000
  const length = n * 1000;
  const bytes = frames.reduce((s, f) => s + f.length, 0);
  const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

  const ftyp = box('ftyp', chars('isom'), u32(512), chars('isomiso2avc1mp41'));
  const mdatHead = new Uint8Array([...u32(bytes + 8), ...chars('mdat')]);

  const avc1 = box('avc1', zeros(6), u16(1), zeros(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), zeros(32), u16(24, 0xffff), box('avcC', avcC));
  const stbl = box(
    'stbl',
    box('stsd', u32(0, 1), avc1),
    box('stts', u32(0, 1, n, 1000)),
    box('stss', u32(0, keys.length, ...keys)),
    box('stsc', u32(0, 1, 1, n, 1)),
    box('stsz', u32(0, 0, n), u32(...frames.map((f) => f.length))),
    box('stco', u32(0, 1, ftyp.length + mdatHead.length)),
  );
  const minf = box('minf', box('vmhd', u32(1), zeros(8)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))), stbl);
  const mdia = box(
    'mdia',
    box('mdhd', u32(0, 0, 0, rate, length), u16(0x55c4, 0)),
    box('hdlr', u32(0, 0), chars('vide'), zeros(12), chars('video\0')),
    minf,
  );
  const tkhd = box('tkhd', u32(3, 0, 0, 1, 0, length), zeros(8), u16(0, 0, 0, 0), matrix, u32(width << 16, height << 16));
  const mvhd = box('mvhd', u32(0, 0, 0, rate, length, 0x10000), u16(0x100), zeros(10), matrix, zeros(24), u32(2));
  const moov = box('moov', mvhd, box('trak', tkhd, mdia));

  return new Blob([ftyp as Uint8Array<ArrayBuffer>, mdatHead, ...frames, moov as Uint8Array<ArrayBuffer>], { type: 'video/mp4' });
}
