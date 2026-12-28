import { decodeOutfit, type Outfit } from './travellerDecode';

self.onmessage = ({ data }: MessageEvent<Outfit>) => {
  const result = decodeOutfit(data);
  const transfer = Object.values(result).flatMap(part => Object.values(part).map(array => array.buffer));
  self.postMessage(result, { transfer });
};
