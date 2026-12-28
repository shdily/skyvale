import { buildDistrictPacket, type DistrictKind } from './districtPacket';

self.onmessage = ({data}: MessageEvent<{compact:boolean; kind:DistrictKind; packed?:boolean}>) => {
  const {packet,transfer} = buildDistrictPacket(data.kind,data.compact,data.packed);
  self.postMessage(packet,{transfer});
};
