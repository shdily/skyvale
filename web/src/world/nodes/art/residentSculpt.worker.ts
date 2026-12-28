import { sculptWardrobe } from './residentSculpt';

self.onmessage = () => {
  const result = sculptWardrobe();
  const transfer = Object.values(result).flatMap(p => [
    p.position.buffer, p.normal.buffer, p.uv.buffer, p.index.buffer, p.slots.buffer, p.shade.buffer,
  ]);
  self.postMessage(result, { transfer });
};
