import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function clamp(v, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function roundedBoxSdf(px, py, cx, cy, halfW, halfH, r) {
  const dx = Math.abs(px - cx) - (halfW - r);
  const dy = Math.abs(py - cy) - (halfH - r);
  const qx = Math.max(dx, 0);
  const qy = Math.max(dy, 0);
  return Math.hypot(qx, qy) + Math.min(Math.max(dx, dy), 0) - r;
}

function segmentDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq === 0 ? 0 : clamp((wx * vx + wy * vy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function blendOver(dst, srcR, srcG, srcB, srcA) {
  const a = clamp(srcA);
  const inv = 1 - a;
  dst[0] = srcR * a + dst[0] * inv;
  dst[1] = srcG * a + dst[1] * inv;
  dst[2] = srcB * a + dst[2] * inv;
  dst[3] = a + dst[3] * inv;
}

function aaCoverage(signedDist, pxScale) {
  const edge = 0.65 / pxScale;
  return clamp(0.5 - signedDist / (2 * edge));
}

function sampleIconPixel(nx, ny, maskable, pxScale) {
  // Normalized coordinate space: [0, 512] x [0, 512]
  const x = nx * 512;
  const y = ny * 512;
  const tDiag = clamp((nx + ny) * 0.5);

  // Background navy gradient (#0b1324 -> #060b14)
  const bgR = mix(11, 6, tDiag);
  const bgG = mix(19, 11, tDiag);
  const bgB = mix(36, 20, tDiag);

  const out = [0, 0, 0, 0];

  if (maskable) {
    out[0] = bgR;
    out[1] = bgG;
    out[2] = bgB;
    out[3] = 1;
  } else {
    const outerSdf = roundedBoxSdf(x, y, 256, 256, 256, 256, 112);
    const outerCov = aaCoverage(outerSdf, pxScale);
    if (outerCov <= 0) {
      return [0, 0, 0, 0];
    }
    out[0] = bgR;
    out[1] = bgG;
    out[2] = bgB;
    out[3] = outerCov;

    // Subtle glowing ring border
    const ringSdf = Math.abs(roundedBoxSdf(x, y, 256, 256, 240, 240, 100)) - 2;
    const ringCov = aaCoverage(ringSdf, pxScale);
    if (ringCov > 0) {
      const ringA = mix(0.42, 0.16, tDiag) * ringCov;
      blendOver(out, mix(59, 34, tDiag), mix(130, 211, tDiag), mix(246, 238, tDiag), ringA);
    }
  }

  // Scale inner artwork slightly down for maskable safe-zone (~15% margin)
  const scale = maskable ? 0.8 : 1.0;
  const sx = 256 + (x - 256) / scale;
  const sy = 256 + (y - 256) / scale;
  const gradT = clamp((sx - 96 + (sy - 96)) / 640);

  // Inner electric blue -> cyan badge (#2563eb -> #06b6d4)
  const badgeSdf = roundedBoxSdf(sx, sy, 256, 256, 160, 160, 72);
  const badgeCov = aaCoverage(badgeSdf, pxScale * scale);
  if (badgeCov > 0) {
    const bR = mix(37, 6, gradT);
    const bG = mix(99, 182, gradT);
    const bB = mix(235, 212, gradT);
    blendOver(out, bR, bG, bB, badgeCov);
  }

  // White vector marks inside the badge:
  // Rect 1: x=148..238, y=148..238 (center 193, half 45, r=18, stroke=24 => halfStroke=12)
  const r1Ring = Math.abs(roundedBoxSdf(sx, sy, 193, 193, 45, 45, 18)) - 12;
  const r2Ring = Math.abs(roundedBoxSdf(sx, sy, 319, 319, 45, 45, 18)) - 12;

  // Circuit path traces: (276,193)->(339,193)->(339,256) and (236,319)->(173,319)->(173,256)
  const dSeg1 = segmentDist(sx, sy, 276, 193, 339, 193) - 12;
  const dSeg2 = segmentDist(sx, sy, 339, 193, 339, 256) - 12;
  const dSeg3 = segmentDist(sx, sy, 236, 319, 173, 319) - 12;
  const dSeg4 = segmentDist(sx, sy, 173, 319, 173, 256) - 12;

  const whiteSdf = Math.min(r1Ring, r2Ring, dSeg1, dSeg2, dSeg3, dSeg4);
  const whiteCov = aaCoverage(whiteSdf, pxScale * scale);
  if (whiteCov > 0) {
    blendOver(out, 255, 255, 255, whiteCov);
  }

  return out;
}

function renderIconPng(size, { maskable = false, canvasWidth = size, canvasHeight = size, iconScale = 1 } = {}) {
  const pxScale = (size * iconScale) / 512;
  const raw = Buffer.alloc(canvasHeight * (1 + canvasWidth * 4));
  const subSamples = 2; // 2x2 supersampling on top of analytical AA edge smoothing

  for (let y = 0; y < canvasHeight; y++) {
    const rowOffset = y * (1 + canvasWidth * 4);
    raw[rowOffset] = 0; // PNG filter type 0
    for (let x = 0; x < canvasWidth; x++) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (let sy = 0; sy < subSamples; sy++) {
        for (let sx = 0; sx < subSamples; sx++) {
          const fx = x + (sx + 0.5) / subSamples;
          const fy = y + (sy + 0.5) / subSamples;
          const iconBox = size * iconScale;
          const ox = (canvasWidth - iconBox) * 0.5;
          const oy = (canvasHeight - iconBox) * 0.5;
          const nx = (fx - ox) / iconBox;
          const ny = (fy - oy) / iconBox;

          let sample;
          if (canvasWidth === size && canvasHeight === size && iconScale === 1) {
            sample = sampleIconPixel(nx, ny, maskable, pxScale);
          } else {
            // Splash screen canvas: solid deep navy #060b14 background with centered badge
            if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1) {
              sample = sampleIconPixel(nx, ny, false, pxScale);
              const base = [6, 11, 20, 1];
              blendOver(base, sample[0], sample[1], sample[2], sample[3]);
              sample = base;
            } else {
              sample = [6, 11, 20, 1];
            }
          }
          accR += sample[0];
          accG += sample[1];
          accB += sample[2];
          accA += sample[3];
        }
      }

      const count = subSamples * subSamples;
      const pOffset = rowOffset + 1 + x * 4;
      raw[pOffset] = Math.round(clamp(accR / count, 0, 255));
      raw[pOffset + 1] = Math.round(clamp(accG / count, 0, 255));
      raw[pOffset + 2] = Math.round(clamp(accB / count, 0, 255));
      raw[pOffset + 3] = Math.round(clamp((accA / count) * 255, 0, 255));
    }
  }

  return encodePng(canvasWidth, canvasHeight, raw);
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rawData) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(rawData, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writePng(targetRelative, buffer) {
  const target = path.resolve(process.cwd(), targetRelative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer);
  console.log(`Generated ${targetRelative} (${buffer.length} bytes)`);
}

// PWA icons
writePng('public/pwa-192x192.png', renderIconPng(192, { maskable: false }));
writePng('public/pwa-512x512.png', renderIconPng(512, { maskable: false }));
writePng('public/pwa-maskable-512x512.png', renderIconPng(512, { maskable: true }));
writePng('public/apple-touch-icon.png', renderIconPng(180, { maskable: false }));

// Android TWA mipmaps + splash screen
const androidDensities = [
  { dir: 'mipmap-mdpi', size: 48 },
  { dir: 'mipmap-hdpi', size: 72 },
  { dir: 'mipmap-xhdpi', size: 96 },
  { dir: 'mipmap-xxhdpi', size: 144 },
  { dir: 'mipmap-xxxhdpi', size: 192 },
];

for (const { dir, size } of androidDensities) {
  const buf = renderIconPng(size, { maskable: false });
  writePng(`android/app/src/main/res/${dir}/ic_launcher.png`, buf);
  writePng(`android/app/src/main/res/${dir}/ic_launcher_round.png`, buf);
}

// Adaptive icon foreground (108dp * 4 = 432px) with transparent outer margin around badge
writePng('android/app/src/main/res/drawable-nodpi/ic_launcher_foreground.png', renderIconPng(432, { maskable: true }));
// TWA splash drawable
writePng(
  'android/app/src/main/res/drawable-nodpi/splash_logo.png',
  renderIconPng(512, { canvasWidth: 512, canvasHeight: 512, iconScale: 0.52 }),
);
