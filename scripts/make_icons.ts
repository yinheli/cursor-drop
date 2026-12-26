#!/usr/bin/env bun
/**
 * Generate Cursor Drop app/tray source icons from a pure-vector definition.
 *
 * Outputs:
 *   assets/icon.png (1024), assets/icons/icon_<size>.png
 *   assets/icon.icns (when `iconutil` is available on macOS)
 *   assets/icon.ico
 *   apps/site/public/{apple-touch-icon,favicon-32,icon-192,icon-512}.png,
 *     favicon.ico (full-bleed opaque tiles so iOS/Android mask them themselves)
 *
 * The mark is the shared Cursor Drop "landed cursor": a text insertion beam in
 * warm paper with a signal-green dot at its baseline, on a deep ink rounded tile.
 * Geometry (32-unit grid) is mirrored in the website header and desktop tray/app
 * painters; keep them in sync.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'assets');
const ICONS = path.join(ASSETS, 'icons');
const SITE_PUBLIC = path.join(ROOT, 'apps/site/public');

const PAPER = [0xf6, 0xf3, 0xea] as const;
const MINT = [0xb8, 0xf5, 0x6a] as const;
const INK_TOP = [0x1c, 0x26, 0x20] as const;
const INK_BOTTOM = [0x07, 0x0c, 0x09] as const;

const BEAM_X0 = 9.4;
const BEAM_X1 = 17.6;
const BEAM_CX = 13.5;
const BEAM_Y0 = 6.6;
const BEAM_Y1 = 25.4;
const BEAM_STROKE = 2.65;
const DOT_X = 23.9;
const DOT_Y = 22.3;
const DOT_R = 3.2;

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function pyRound(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

function smooth(d: number): number {
  return clamp01(0.5 - d);
}

function roundedRectSdf(
  x: number,
  y: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
): number {
  const cx = x0 + w / 2;
  const cy = y0 + h / 2;
  const qx = Math.abs(x - cx) - (w / 2 - r);
  const qy = Math.abs(y - cy) - (h / 2 - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function segmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const denom = vx * vx + vy * vy;
  const t = denom === 0 ? 0 : Math.max(0, Math.min(1, (wx * vx + wy * vy) / denom));
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

function beamAlpha(px: number, py: number, ox: number, oy: number, scale: number): number {
  const ux = (px - ox) / scale;
  const uy = (py - oy) / scale;
  const hw = BEAM_STROKE / 2;
  const d = Math.min(
    segmentDist(ux, uy, BEAM_X0, BEAM_Y0, BEAM_X1, BEAM_Y0),
    segmentDist(ux, uy, BEAM_CX, BEAM_Y0, BEAM_CX, BEAM_Y1),
    segmentDist(ux, uy, BEAM_X0, BEAM_Y1, BEAM_X1, BEAM_Y1),
  ) - hw;
  return smooth(d * scale);
}

function dotAlpha(px: number, py: number, ox: number, oy: number, scale: number): number {
  const ux = (px - ox) / scale;
  const uy = (py - oy) / scale;
  return smooth((Math.hypot(ux - DOT_X, uy - DOT_Y) - DOT_R) * scale);
}

function render(size: number, bleed = false): Uint8Array {
  const supersample = size >= 512 ? 1 : 2;
  const inv = 1 / (supersample * supersample);

  const margin = bleed ? 0 : size * 0.085;
  const tile = size - margin * 2;
  const radius = bleed ? 0 : tile * 0.225;
  // The 32-unit mark occupies the central 80% of the tile, matching the site header.
  // Full-bleed icons keep the same mark scale on an unmasked square canvas.
  const markSpan = bleed ? size * (1 - 2 * 0.085) * 0.8 : tile * 0.8;
  const markScale = markSpan / 32;
  const ox = margin + (tile - markSpan) / 2;
  const oy = margin + (tile - markSpan) / 2;

  const out = new Uint8Array(size * size * 4);
  let idx = 0;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let bgCov = 0;
      let beamCov = 0;
      let dotCov = 0;
      for (let sy = 0; sy < supersample; sy++) {
        for (let sx = 0; sx < supersample; sx++) {
          const x = px + (sx + 0.5) / supersample;
          const y = py + (sy + 0.5) / supersample;
          const inside =
            roundedRectSdf(x, y, margin, margin, tile, tile, radius) <= 0 ? 1 : 0;
          if (inside > 0) {
            bgCov += inside;
            beamCov += beamAlpha(x, y, ox, oy, markScale);
            dotCov += dotAlpha(x, y, ox, oy, markScale);
          }
        }
      }
      bgCov *= inv;
      beamCov *= inv;
      dotCov *= inv;
      if (bgCov <= 0 && beamCov <= 0 && dotCov <= 0) {
        idx += 4;
        continue;
      }
      const t = clamp01((py - margin) / tile);
      const bg = [
        INK_TOP[0] + (INK_BOTTOM[0] - INK_TOP[0]) * t,
        INK_TOP[1] + (INK_BOTTOM[1] - INK_TOP[1]) * t,
        INK_TOP[2] + (INK_BOTTOM[2] - INK_TOP[2]) * t,
      ];
      let a = bgCov;
      let r = bg[0] * bgCov;
      let g = bg[1] * bgCov;
      let b = bg[2] * bgCov;
      r = PAPER[0] * beamCov + r * (1 - beamCov);
      g = PAPER[1] * beamCov + g * (1 - beamCov);
      b = PAPER[2] * beamCov + b * (1 - beamCov);
      a = beamCov + a * (1 - beamCov);
      r = MINT[0] * dotCov + r * (1 - dotCov);
      g = MINT[1] * dotCov + g * (1 - dotCov);
      b = MINT[2] * dotCov + b * (1 - dotCov);
      a = dotCov + a * (1 - dotCov);
      if (a <= 0) {
        idx += 4;
        continue;
      }
      out[idx] = pyRound(clamp01(r / a / 255) * 255);
      out[idx + 1] = pyRound(clamp01(g / a / 255) * 255);
      out[idx + 2] = pyRound(clamp01(b / a / 255) * 255);
      out[idx + 3] = pyRound(clamp01(a) * 255);
      idx += 4;
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(tag: string, data: Uint8Array): Buffer {
  const tagBuf = Buffer.from(tag, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tagBuf, Buffer.from(data)])), 0);
  return Buffer.concat([len, tagBuf, Buffer.from(data), crc]);
}

function pngBytes(size: number, rgba: Uint8Array): Buffer {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowStart + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function icoBytes(images: Array<[number, Buffer]>): Buffer {
  const count = images.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries: Buffer[] = [];
  let offset = 6 + 16 * count;
  for (const [size, data] of images) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map(([, data]) => data)]);
}

function main(): number {
  fs.mkdirSync(ICONS, { recursive: true });
  const sizes = [16, 32, 48, 64, 128, 256, 512, 1024];
  const rendered = new Map<number, Buffer>();
  for (const size of sizes) {
    const data = pngBytes(size, render(size));
    rendered.set(size, data);
    fs.writeFileSync(path.join(ICONS, `icon_${size}.png`), data);
    console.log(`rendered ${size}x${size}`);
  }
  fs.writeFileSync(path.join(ASSETS, 'icon.png'), rendered.get(1024)!);

  const ico = icoBytes([16, 32, 48, 64, 128, 256].map((s) => [s, rendered.get(s)!]));
  fs.writeFileSync(path.join(ASSETS, 'icon.ico'), ico);

  const siteIcons: Array<[string, number]> = [
    ['apple-touch-icon.png', 180],
    ['favicon-32.png', 32],
    ['icon-192.png', 192],
    ['icon-512.png', 512],
  ];
  for (const [name, size] of siteIcons) {
    fs.writeFileSync(path.join(SITE_PUBLIC, name), pngBytes(size, render(size, true)));
    console.log(`rendered site ${name} (${size}x${size})`);
  }
  const siteIco = icoBytes(
    [16, 32, 48].map((size) => [size, pngBytes(size, render(size, true))]),
  );
  fs.writeFileSync(path.join(SITE_PUBLIC, 'favicon.ico'), siteIco);
  console.log('rendered site favicon.ico (16/32/48)');

  const iconset = path.join(ASSETS, 'icon.iconset');
  fs.rmSync(iconset, { recursive: true, force: true });
  fs.mkdirSync(iconset, { recursive: true });
  const mapping: Record<string, number> = {
    'icon_16x16.png': 16,
    'icon_16x16@2x.png': 32,
    'icon_32x32.png': 32,
    'icon_32x32@2x.png': 64,
    'icon_128x128.png': 128,
    'icon_128x128@2x.png': 256,
    'icon_256x256.png': 256,
    'icon_256x256@2x.png': 512,
    'icon_512x512.png': 512,
    'icon_512x512@2x.png': 1024,
  };
  for (const [name, size] of Object.entries(mapping)) {
    fs.writeFileSync(path.join(iconset, name), rendered.get(size)!);
  }
  const isMac = process.platform === 'darwin';
  if (isMac) {
    const result = spawnSync('iconutil', [
      '-c',
      'icns',
      iconset,
      '-o',
      path.join(ASSETS, 'icon.icns'),
    ]);
    if (result.error || result.status !== 0) {
      console.warn('iconutil unavailable or failed; skipped assets/icon.icns (iconset removed)');
    } else {
      console.log('wrote assets/icon.icns');
    }
  } else {
    console.log('iconutil unavailable; skipped assets/icon.icns (iconset removed)');
  }
  fs.rmSync(iconset, { recursive: true, force: true });
  return 0;
}

process.exitCode = main();
