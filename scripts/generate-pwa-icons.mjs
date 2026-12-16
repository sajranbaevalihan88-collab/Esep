/**
 * Zero-dependency deterministic PNG generator for Esep PWA icons & install screenshots.
 * Uses signed-distance-field (SDF) 4x4 supersampled anti-aliasing + Node built-in zlib.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(process.cwd());
const ICONS_DIR = path.join(ROOT, 'public', 'icons');
const SHOTS_DIR = path.join(ROOT, 'public', 'screenshots');
fs.mkdirSync(ICONS_DIR, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

// Minimal CRC32 + PNG writer
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return out + inside - r;
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function gradColor(t) {
  // #1E3A8A (0%) -> #2563EB (55%) -> #0EA5E9 (100%)
  const c0 = [30, 58, 138];
  const c1 = [37, 99, 235];
  const c2 = [14, 165, 233];
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0.55) {
    const u = clamped / 0.55;
    return [lerp(c0[0], c1[0], u), lerp(c0[1], c1[1], u), lerp(c0[2], c1[2], u)];
  }
  const u = (clamped - 0.55) / 0.45;
  return [lerp(c1[0], c2[0], u), lerp(c1[1], c2[1], u), lerp(c1[2], c2[2], u)];
}

function blendOver(dst, srcR, srcG, srcB, srcA) {
  const a = Math.max(0, Math.min(1, srcA));
  dst[0] = srcR * a + dst[0] * (1 - a);
  dst[1] = srcG * a + dst[1] * (1 - a);
  dst[2] = srcB * a + dst[2] * (1 - a);
  dst[3] = a + dst[3] * (1 - a);
}

function renderEsepIcon(size, { maskable = false, opaque = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const scaleMark = maskable ? 0.68 : opaque ? 0.8 : 1.0;
  const aa = 1.15 * (512 / size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Map pixel center to 0..512 SVG coordinate space
      const sx = ((x + 0.5) / size) * 512;
      const sy = ((y + 0.5) / size) * 512;

      const t = (sx + sy) / 1024;
      const [gr, gg, gb] = gradColor(t);

      let bgA = 1;
      if (!maskable && !opaque) {
        const dBg = sdRoundedBox(sx, sy, 256, 256, 256, 256, 124);
        bgA = Math.max(0, Math.min(1, 0.5 - dBg / aa));
      }

      const px = [0, 0, 0, 0];
      if (bgA > 0) {
        px[0] = gr;
        px[1] = gg;
        px[2] = gb;
        px[3] = bgA;
      }

      if (bgA > 0.001) {
        // Transform into centered mark coordinate space
        const mx = (sx - 256) / scaleMark + 256;
        const my = (sy - 256) / scaleMark + 256;
        const maa = aa / scaleMark;

        // Top bar: x=128..384 (cx=256, hw=128), y=132..184 (cy=158, hh=26), r=26, #FFFFFF
        const dTop = sdRoundedBox(mx, my, 256, 158, 128, 26, 26);
        const aTop = Math.max(0, Math.min(1, 0.5 - dTop / maa)) * bgA;
        if (aTop > 0) blendOver(px, 255, 255, 255, aTop);

        // Middle bar: x=128..322 (cx=225, hw=97), y=230..282 (cy=256, hh=26), r=26, #BAE6FD
        const dMid = sdRoundedBox(mx, my, 225, 256, 97, 26, 26);
        const aMid = Math.max(0, Math.min(1, 0.5 - dMid / maa)) * bgA;
        if (aMid > 0) blendOver(px, 186, 230, 253, aMid);

        // Bottom bar: x=128..384 (cx=256, hw=128), y=328..380 (cy=354, hh=26), r=26, #FFFFFF
        const dBot = sdRoundedBox(mx, my, 256, 354, 128, 26, 26);
        const aBot = Math.max(0, Math.min(1, 0.5 - dBot / maa)) * bgA;
        if (aBot > 0) blendOver(px, 255, 255, 255, aBot);

        // Sky-blue dot: cx=364, cy=256, r=28, #38BDF8
        const dDot = sdCircle(mx, my, 364, 256, 28);
        const aDot = Math.max(0, Math.min(1, 0.5 - dDot / maa)) * bgA;
        if (aDot > 0) blendOver(px, 56, 189, 248, aDot);
      }

      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(px[0]);
      buf[idx + 1] = Math.round(px[1]);
      buf[idx + 2] = Math.round(px[2]);
      buf[idx + 3] = Math.round(px[3] * 255);
    }
  }
  return encodePng(size, size, buf);
}

// Clean vector UI mockup PNG for Chrome's Richer Install UI (narrow 540x960 & wide 1280x720)
function renderInstallPreview(width, height, narrow) {
  const buf = Buffer.alloc(width * height * 4);
  const fillRect = (x0, y0, w, h, r, g, b, rad = 0) => {
    const cx = x0 + w / 2;
    const cy = y0 + h / 2;
    const hw = w / 2;
    const hh = h / 2;
    const minX = Math.max(0, Math.floor(x0 - 2));
    const maxX = Math.min(width - 1, Math.ceil(x0 + w + 2));
    const minY = Math.max(0, Math.floor(y0 - 2));
    const maxY = Math.min(height - 1, Math.ceil(y0 + h + 2));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d = rad > 0 ? sdRoundedBox(x + 0.5, y + 0.5, cx, cy, hw, hh, rad) : Math.max(Math.abs(x + 0.5 - cx) - hw, Math.abs(y + 0.5 - cy) - hh);
        const a = Math.max(0, Math.min(1, 0.5 - d));
        if (a <= 0) continue;
        const i = (y * width + x) * 4;
        buf[i] = Math.round(r * a + buf[i] * (1 - a));
        buf[i + 1] = Math.round(g * a + buf[i + 1] * (1 - a));
        buf[i + 2] = Math.round(b * a + buf[i + 2] * (1 - a));
        buf[i + 3] = 255;
      }
    }
  };

  // Background #f8fafc
  for (let i = 0; i < width * height; i++) {
    buf[i * 4] = 248;
    buf[i * 4 + 1] = 250;
    buf[i * 4 + 2] = 252;
    buf[i * 4 + 3] = 255;
  }

  if (narrow) {
    // Top cobalt bar
    fillRect(0, 0, width, 110, 37, 99, 235, 0);
    fillRect(28, 34, 42, 42, 255, 255, 255, 12);
    fillRect(38, 44, 22, 5, 37, 99, 235, 2.5);
    fillRect(38, 53, 16, 5, 14, 165, 233, 2.5);
    fillRect(38, 62, 22, 5, 37, 99, 235, 2.5);
    fillRect(86, 42, 120, 14, 255, 255, 255, 6);
    fillRect(86, 64, 180, 9, 191, 219, 254, 4);

    // 2x2 KPI cards
    const cardW = (width - 68) / 2;
    fillRect(24, 134, cardW, 118, 255, 255, 255, 18);
    fillRect(42, 156, 90, 10, 148, 163, 184, 5);
    fillRect(42, 182, 140, 24, 15, 23, 42, 7);
    fillRect(42, 218, 110, 10, 37, 99, 235, 5);

    fillRect(44 + cardW, 134, cardW, 118, 255, 255, 255, 18);
    fillRect(62 + cardW, 156, 95, 10, 148, 163, 184, 5);
    fillRect(62 + cardW, 182, 130, 24, 22, 163, 74, 7);
    fillRect(62 + cardW, 218, 100, 10, 100, 116, 139, 5);

    // Quick POS product grid preview
    fillRect(24, 276, width - 48, 340, 255, 255, 255, 20);
    fillRect(44, 298, 170, 14, 15, 23, 42, 6);
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const bx = 44 + col * ((width - 104) / 2 + 16);
        const by = 330 + row * 132;
        const bw = (width - 104) / 2;
        fillRect(bx, by, bw, 116, 241, 245, 249, 14);
        fillRect(bx + 14, by + 16, bw - 50, 12, 30, 41, 59, 5);
        fillRect(bx + 14, by + 40, bw - 80, 9, 148, 163, 184, 4);
        fillRect(bx + 14, by + 76, 86, 20, 37, 99, 235, 6);
      }
    }

    // Checkout CTA
    fillRect(24, 640, width - 48, 180, 255, 255, 255, 20);
    fillRect(44, 664, 180, 14, 15, 23, 42, 6);
    fillRect(44, 694, width - 88, 42, 239, 246, 255, 12);
    fillRect(44, 752, width - 88, 48, 37, 99, 235, 14);

    // Bottom 5-tab bar
    fillRect(0, height - 86, width, 86, 255, 255, 255, 0);
    for (let i = 0; i < 5; i++) {
      const cx = (width / 5) * i + width / 10;
      if (i === 2) {
        fillRect(cx - 46, height - 74, 92, 52, 37, 99, 235, 16);
      } else {
        fillRect(cx - 14, height - 60, 28, 28, 203, 213, 225, 8);
      }
    }
  } else {
    // Wide desktop preview
    fillRect(0, 0, 250, height, 255, 255, 255, 0);
    fillRect(28, 28, 44, 44, 37, 99, 235, 12);
    fillRect(86, 36, 95, 16, 15, 23, 42, 6);
    fillRect(86, 58, 120, 9, 148, 163, 184, 4);
    for (let i = 0; i < 5; i++) {
      const active = i === 1;
      fillRect(22, 116 + i * 56, 206, 44, active ? 37 : 241, active ? 99 : 245, active ? 235 : 249, 12);
    }
    // Header
    fillRect(250, 0, width - 250, 68, 255, 255, 255, 0);
    // 3 KPI cards
    const cw = (width - 330) / 3;
    for (let i = 0; i < 3; i++) {
      const x = 282 + i * (cw + 16);
      fillRect(x, 96, cw, 124, 255, 255, 255, 18);
      fillRect(x + 22, 120, 110, 11, 148, 163, 184, 5);
      fillRect(x + 22, 148, 160, 28, 15, 23, 42, 7);
      fillRect(x + 22, 190, 130, 10, 37, 99, 235, 5);
    }
    // Chart card + list card
    fillRect(282, 244, 610, 440, 255, 255, 255, 20);
    for (let b = 0; b < 12; b++) {
      const bh = 70 + ((b * 57) % 210);
      fillRect(318 + b * 44, 640 - bh, 22, bh, 37, 99, 235, 6);
      fillRect(342 + b * 44, 640 - Math.round(bh * 0.45), 10, Math.round(bh * 0.45), 56, 189, 248, 4);
    }
    fillRect(912, 244, width - 944, 440, 255, 255, 255, 20);
    for (let r = 0; r < 5; r++) {
      fillRect(934, 290 + r * 72, width - 988, 56, 241, 245, 249, 12);
    }
  }
  return encodePng(width, height, buf);
}

const outputs = [
  { file: path.join(ICONS_DIR, 'icon-192.png'), data: renderEsepIcon(192, { maskable: false }) },
  { file: path.join(ICONS_DIR, 'icon-512.png'), data: renderEsepIcon(512, { maskable: false }) },
  { file: path.join(ICONS_DIR, 'icon-192-maskable.png'), data: renderEsepIcon(192, { maskable: true }) },
  { file: path.join(ICONS_DIR, 'icon-512-maskable.png'), data: renderEsepIcon(512, { maskable: true }) },
  { file: path.join(ICONS_DIR, 'apple-touch-icon-180.png'), data: renderEsepIcon(180, { opaque: true }) },
  { file: path.join(ICONS_DIR, 'favicon-32.png'), data: renderEsepIcon(32, { maskable: false }) },
  { file: path.join(SHOTS_DIR, 'mobile-pos.png'), data: renderInstallPreview(540, 960, true) },
  { file: path.join(SHOTS_DIR, 'desktop-dashboard.png'), data: renderInstallPreview(1280, 720, false) },
];

for (const out of outputs) {
  fs.writeFileSync(out.file, out.data);
  console.log(`Generated ${path.relative(ROOT, out.file)} (${out.data.length} bytes)`);
}
