// Generates the PWA icon set into `public/` from a single vector description.
//
// No dependency: a minimal PNG encoder sits on top of Node's built-in `zlib`.
// The mark is a white gable "house" on the app's ink background (#171717),
// drawn at 4x supersampling so the edges are smooth. Run with:
//
//   node scripts/generate-icons.mjs

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public");

// --- Minimal PNG encoder (RGBA, 8-bit) -------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

function encodePng(size, rgba) {
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- The mark --------------------------------------------------------

const BG = [0x17, 0x17, 0x17]; // ink
const FG = [0xff, 0xff, 0xff]; // white

// The house and its door in unit space (0..1), scaled about the centre.
function glyph(scale) {
  const s = (x, y) => [0.5 + (x - 0.5) * scale, 0.5 + (y - 0.5) * scale];
  const house = [
    [0.5, 0.24],
    [0.8, 0.46],
    [0.8, 0.8],
    [0.2, 0.8],
    [0.2, 0.46],
  ].map(([x, y]) => s(x, y));
  const door = {
    x0: 0.5 + (0.44 - 0.5) * scale,
    x1: 0.5 + (0.56 - 0.5) * scale,
    yTop: 0.5 + (0.58 - 0.5) * scale,
    yBot: 0.5 + (0.8 - 0.5) * scale,
  };
  return { house, door };
}

function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInDoor(px, py, d) {
  if (px < d.x0 || px > d.x1 || py < d.yTop || py > d.yBot) return false;
  const r = (d.x1 - d.x0) / 2;
  const cx = (d.x0 + d.x1) / 2;
  const capY = d.yTop + r;
  if (py >= capY) return true; // rectangular body
  const dx = px - cx;
  const dy = py - capY;
  return dx * dx + dy * dy <= r * r; // semicircular top
}

function render(size, scale) {
  const SS = 4; // supersampling: 16 samples per pixel
  const rgba = Buffer.alloc(size * size * 4);
  const { house, door } = glyph(scale);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = (x + (sx + 0.5) / SS) / size;
          const py = (y + (sy + 0.5) / SS) / size;
          let colour = BG;
          if (pointInPolygon(px, py, house)) colour = FG;
          if (pointInDoor(px, py, door)) colour = BG;
          r += colour[0];
          g += colour[1];
          b += colour[2];
        }
      }
      const n = SS * SS;
      const o = (y * size + x) * 4;
      rgba[o] = Math.round(r / n);
      rgba[o + 1] = Math.round(g / n);
      rgba[o + 2] = Math.round(b / n);
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

// --- Output ----------------------------------------------------------

// The maskable icon keeps the mark inside the 80% safe zone (a circle of
// radius 0.4 from the centre), where a launcher will never crop it.
const targets = [
  { file: "icon-192.png", size: 192, scale: 1 },
  { file: "icon-512.png", size: 512, scale: 1 },
  { file: "icon-maskable-512.png", size: 512, scale: 0.88 },
  { file: "apple-touch-icon.png", size: 180, scale: 1 },
];

mkdirSync(outDir, { recursive: true });

for (const { file, size, scale } of targets) {
  const png = encodePng(size, render(size, scale));
  writeFileSync(join(outDir, file), png);
  console.log(`wrote public/${file} (${size}x${size})`);
}
