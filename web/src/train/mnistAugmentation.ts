import type { MnistSplit } from './mnist';

export function augmentDigits(source: MnistSplit, angle: number, noise: number, target?: readonly number[]): MnistSplit {
  const pixels = source.pixels.slice();
  let seed = 42;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let image = 0; image < source.count; image += 1) {
    if (target && !target.includes(source.labels[image])) continue;
    if (random() >= 0.5) continue;
    const radians = (random() * 2 - 1) * angle * Math.PI / 180;
    const sin = Math.sin(radians);
    const cos = Math.cos(radians);
    const offset = image * 784;
    for (let y = 0; y < 28; y += 1) for (let x = 0; x < 28; x += 1) {
      const sx = Math.round(13.5 + (x - 13.5) * cos - (y - 13.5) * sin);
      const sy = Math.round(13.5 + (x - 13.5) * sin + (y - 13.5) * cos);
      const value = sx < 0 || sx > 27 || sy < 0 || sy > 27 ? 0 : source.pixels[offset + sy * 28 + sx];
      pixels[offset + y * 28 + x] = Math.max(0, Math.min(255, value + (random() * 2 - 1) * noise));
    }
  }
  return { ...source, pixels };
}
