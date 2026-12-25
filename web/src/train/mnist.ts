/**
 * MNIST-lite: 150 images per class for training, 30 per class for test.
 * Stored as one base64 blob of uint8 grayscale (28×28), fetched on demand so
 * the main bundle stays small.
 */

export interface MnistSplit {
  count: number;
  labels: number[];
  pixels: Uint8Array;
}

export interface MnistLite {
  size: number;
  train: MnistSplit;
  test: MnistSplit;
}

export function filterDigits(split: MnistSplit, allowed: readonly number[]): MnistSplit {
  const digits = new Set(allowed);
  const labels = split.labels.filter(label => digits.has(label));
  const pixels = new Uint8Array(labels.length * 784);
  let target = 0;
  for (let source = 0; source < split.count; source += 1) {
    if (!digits.has(split.labels[source])) continue;
    pixels.set(split.pixels.subarray(source * 784, (source + 1) * 784), target * 784);
    target += 1;
  }
  return { count: labels.length, labels, pixels };
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let cache: MnistLite | null = null;

export async function loadMnistLite(): Promise<MnistLite> {
  if (cache) return cache;
  const response = await fetch(`${import.meta.env.BASE_URL}datasets/mnist-lite.json`);
  if (!response.ok) throw new Error(`MNIST-lite 加载失败：HTTP ${response.status}`);
  const raw = (await response.json()) as {
    size: number;
    train: { count: number; labels: number[]; pixels: string };
    test: { count: number; labels: number[]; pixels: string };
  };
  cache = {
    size: raw.size,
    train: { count: raw.train.count, labels: raw.train.labels, pixels: decodeBase64(raw.train.pixels) },
    test: { count: raw.test.count, labels: raw.test.labels, pixels: decodeBase64(raw.test.pixels) },
  };
  return cache;
}

/** Copy one 28×28 image into a canvas-friendly RGBA buffer. */
export function imageToRgba(split: MnistSplit, index: number, size = 28): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const base = index * 784;
  for (let i = 0; i < 784; i += 1) {
    const v = split.pixels[base + i];
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}
