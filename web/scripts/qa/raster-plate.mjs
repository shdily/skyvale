// Lossless PNG for colour masks that are identical every time a HUD element mounts.
// Node-only. Canvas and browser startup are deliberately outside this asset pipeline.
import { crc32, deflateSync } from 'node:zlib';
import { Buffer } from 'node:buffer';

function chunk(type, bytes) {
  const block = Buffer.alloc(12 + bytes.length);
  block.writeUInt32BE(bytes.length);
  block.write(type, 4, 'ascii');
  bytes.copy(block, 8);
  block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4);
  return block;
}

/** Pixel coordinates are integers starting at 0. The callback returns an alpha byte. */
export function encodeTint(width, height, rgb, alpha) {
  const byte = n => Number.isInteger(n) && n >= 0 && n <= 255;
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 4096)
      || rgb.length !== 3 || !rgb.every(byte)) throw new RangeError('Invalid plate dimensions or tint');
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 3; // Each pixel indexes the tint's opacity ramp.
  const pixels = Buffer.alloc((width + 1) * height);
  let max = 0;
  for (let y = 0; y < height; y++) {
    let i = y * (width + 1) + 1; // no filter
    for (let x = 0; x < width; x++) {
      const value = alpha(x, y);
      if (!byte(value)) throw new RangeError('Invalid alpha byte at ' + x + ',' + y);
      pixels[i++] = value;
      max = Math.max(max, value);
    }
  }
  const palette = Buffer.alloc((max + 1) * 3, Buffer.from(rgb));
  const opacity = Buffer.from(Array.from({ length: max + 1 }, (_, i) => i));
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'), chunk('IHDR',header),
    chunk('PLTE',palette), chunk('tRNS',opacity), chunk('IDAT',deflateSync(pixels,{level:9})),
    chunk('IEND', Buffer.alloc(0))]);
}
