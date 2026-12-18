// Generates the PWA PNG icons with no image dependencies (raw PNG via zlib).
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x / size, y / size);
      raw.set([r, g, b, a], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// street lamp with a warm glow over a dark background
function icon(pad) {
  return (u, v) => {
    const x = (u - 0.5) / (1 - pad * 2) + 0.5, y = (v - 0.5) / (1 - pad * 2) + 0.5;
    const glow = Math.max(0, 1 - Math.hypot(x - 0.5, (y - 0.42) * 1.15) / 0.45);
    let r = 5 + 250 * glow ** 2, g = 7 + 200 * glow ** 2, b = 12 + 110 * glow ** 2.4;
    const inPole = Math.abs(x - 0.5) < 0.025 && y > 0.3 && y < 0.88;
    const inHead = Math.abs(x - 0.5) < 0.13 && y > 0.25 && y < 0.31;
    const inBase = Math.abs(x - 0.5) < 0.09 && y > 0.84 && y < 0.9;
    const inBulb = Math.abs(x - 0.5) < 0.1 && y >= 0.31 && y < 0.33;
    if (inPole || inHead || inBase) { r = 20; g = 22; b = 28; }
    if (inBulb) { r = 255; g = 240; b = 200; }
    return [Math.min(255, r) | 0, Math.min(255, g) | 0, Math.min(255, b) | 0, 255];
  };
}
writeFileSync('public/pwa-192.png', png(192, icon(0)));
writeFileSync('public/pwa-512.png', png(512, icon(0)));
writeFileSync('public/pwa-512-maskable.png', png(512, icon(0.12)));
writeFileSync('public/apple-touch-icon.png', png(180, icon(0.06)));
writeFileSync('public/favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="g" cx="50%" cy="42%" r="50%"><stop offset="0" stop-color="#ffd27a"/><stop offset="1" stop-color="#05070c"/></radialGradient></defs><rect width="64" height="64" rx="12" fill="url(#g)"/><rect x="30.5" y="19" width="3" height="37" fill="#14161c"/><rect x="24" y="16" width="16" height="4" fill="#14161c"/><rect x="25" y="20" width="14" height="1.5" fill="#fff0c8"/></svg>`);
console.log('icons written');
