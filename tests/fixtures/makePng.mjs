// Generates tests/fixtures/logo.png (a simple badge logo with transparency) using only node:zlib.
import zlib from 'node:zlib';
import fs from 'node:fs';
const W = 400, H = 400;
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0;
  for (let x = 0; x < W; x++) {
    const o = y * (W * 4 + 1) + 1 + x * 4;
    const dx = x - W / 2, dy = y - H / 2, r = Math.hypot(dx, dy);
    let c = [0, 0, 0, 0];
    if (r < 190) c = [0x1f, 0x5f, 0xbf, 255];
    if (r < 150) c = [255, 255, 255, 255];
    if (r < 150 && Math.abs(dx) < 110 && Math.abs(dy) < 30) c = [0xe8, 0x50, 0x1c, 255];
    if (r < 150 && Math.abs(dy + 70) < 18 && Math.abs(dx) < 70) c = [0x1d, 0x24, 0x33, 255];
    raw.set(c, o);
  }
}
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
fs.writeFileSync(new URL('./logo.png', import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('ok');
